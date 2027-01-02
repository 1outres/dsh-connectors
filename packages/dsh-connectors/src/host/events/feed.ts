import type {
  ConnectorAccountRule,
  ConnectorEntries,
  ConnectorEvent,
  ConnectorEventFeed,
  ConnectorEventSource,
  ConnectorSettingValues,
  Disposer,
  EventBatch,
  EventRecord,
  EventStreamHealth,
  EventStreamRef,
  EventStreamView,
  EventSubscription,
  ResolvedEntry,
  TargetRef,
} from "../../contract"
import { EVENT_PRUNE_INTERVAL_MS, type EventScope } from "../../shared/events"
import { entrySettingValues } from "../../shared/values"
import type { ConnectionGateway } from "../connection-gateway"
import type { DefinitionResolver } from "../definitions"
import { createWriteQueue } from "../queue"
import type { ConnectorRepository, ConnectorTable } from "../repository"
import { type EventStreamRecord, streamKeyOf } from "./domain"
import { createEventPoller, type EventPoller, type EventStreamSpec } from "./poller"
import { createEventStore, type EventStore } from "./store"

export interface EventFeedDeps {
  readonly streams: ConnectorTable<EventStreamRecord>
  readonly records: ConnectorTable<EventRecord>
  readonly repository: ConnectorRepository
  readonly entries: ConnectorEntries
  readonly definitions: DefinitionResolver
  readonly gateway: ConnectionGateway
  readonly now: () => number
  readonly later: (ms: number, work: () => void) => () => void
  readonly warn: (message: string) => void
}

export interface EventFeedRuntime {
  readonly feed: ConnectorEventFeed
  sync(): void
  dispose(): Promise<void>
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

interface EventContext {
  readonly item: ResolvedEntry
  readonly connector: string
  readonly rule: ConnectorAccountRule
  readonly source: ConnectorEventSource<unknown>
  readonly settings: ConnectorSettingValues
}

interface EventReceiver {
  readonly subscription: EventSubscription
  readonly target: TargetRef
  readonly inScope: EventScope
}

function scopeOf(context: EventContext): EventScope {
  return (event) => context.source.inScope?.(event, context.item.values.settings) ?? true
}

export function createEventFeed(deps: EventFeedDeps): EventFeedRuntime {
  const queue = createWriteQueue()
  const store: EventStore = createEventStore({
    streams: deps.streams,
    records: deps.records,
    queue,
    now: deps.now,
  })
  const subscriptions = new Set<EventSubscription>()
  const healthListeners = new Set<() => void>()
  const dropPending = new Set<string>()
  let closed = false
  let pruneCancel: () => void = () => {}

  const notifyHealth = (): void => {
    for (const listener of [...healthListeners]) {
      try {
        listener()
      } catch (error) {
        deps.warn(`connector-hub: an event health listener failed: ${messageOf(error)}`)
      }
    }
  }

  const contextOf = (target: TargetRef, entryId: string): EventContext | undefined => {
    let resolved: ReturnType<ConnectorEntries["resolve"]>
    try {
      resolved = deps.entries.resolve(target)
    } catch {
      return undefined
    }
    const item = resolved.entries.find((candidate) => candidate.entry.id === entryId)
    if (item === undefined || !item.active) return undefined
    const stored = deps.repository.entry(entryId)
    if (stored === undefined) return undefined
    const built = deps.definitions.resolve(stored)
    if (built.state !== "built") return undefined
    const source = built.definition.events
    const rule = built.definition.accounts
    if (source === undefined || rule === undefined) return undefined
    const settings = entrySettingValues(built.definition, stored.base)
    if (!settings.ok) return undefined
    return { item, connector: built.definition.id, rule, source, settings: settings.values }
  }

  const usableContextOf = (
    target: TargetRef,
    entryId: string,
    connectionId: string,
  ): EventContext | undefined => {
    const context = contextOf(target, entryId)
    if (context === undefined) return undefined
    const usable = deps.gateway.usable(context.rule, context.item.values.accounts)
    return usable.includes(connectionId) ? context : undefined
  }

  const receiversOf = (ref: EventStreamRef): readonly EventReceiver[] => {
    const found: EventReceiver[] = []
    for (const subscription of [...subscriptions]) {
      let interests: ReturnType<EventSubscription["interests"]>
      try {
        interests = subscription.interests()
      } catch (error) {
        deps.warn(
          `connector-hub: an event subscription failed to list its interests: ${messageOf(error)}`,
        )
        continue
      }
      const receivers = new Map<string, EventReceiver>()
      for (const interest of interests) {
        if (interest.entryId !== ref.entryId) continue
        const key = `${interest.target.kind}\u0000${interest.target.id}`
        if (receivers.has(key)) continue
        const context = usableContextOf(interest.target, ref.entryId, ref.connectionId)
        if (context === undefined) continue
        receivers.set(key, { subscription, target: interest.target, inScope: scopeOf(context) })
      }
      found.push(...receivers.values())
    }
    return found
  }

  const wants = (receiver: EventReceiver, event: ConnectorEvent): boolean => {
    try {
      return receiver.inScope(event)
    } catch (error) {
      deps.warn(`connector-hub: an event scope check failed: ${messageOf(error)}`)
      return true
    }
  }

  const wantedEvents = (
    ref: EventStreamRef,
    events: readonly ConnectorEvent[],
  ): readonly ConnectorEvent[] => {
    const receivers = receiversOf(ref)
    if (receivers.length === 0) return events
    return events.filter((event) => receivers.some((receiver) => wants(receiver, event)))
  }

  const deliver = (ref: EventStreamRef, records: readonly EventRecord[]): void => {
    if (records.length === 0) return
    for (const { subscription, target, inScope } of receiversOf(ref)) {
      try {
        const batch: EventBatch = {
          target,
          stream: ref,
          records: records.filter((record) => inScope(record.event)),
        }
        subscription.deliver(batch)
      } catch (error) {
        deps.warn(
          `connector-hub: an event subscription failed to take a batch: ${messageOf(error)}`,
        )
      }
    }
  }

  const poller: EventPoller = createEventPoller({
    store,
    gateway: deps.gateway,
    now: deps.now,
    later: deps.later,
    warn: deps.warn,
    onChange: notifyHealth,
    wanted: wantedEvents,
    delivered: deliver,
  })

  const assignedToEntry = (entryId: string, connectionId: string): boolean => {
    const entry = deps.repository.entry(entryId)
    if (entry === undefined) return false
    if (entry.base.accounts.includes(connectionId)) return true
    return deps.repository
      .overridesOfEntry(entryId)
      .some((record) => record.override.accounts?.includes(connectionId) === true)
  }

  const dropStream = (entryId: string, connectionId: string): void => {
    const key = streamKeyOf(entryId, connectionId)
    if (dropPending.has(key)) return
    dropPending.add(key)
    void store.drop(entryId, connectionId).then(
      () => {
        dropPending.delete(key)
        notifyHealth()
      },
      (error: unknown) => {
        dropPending.delete(key)
        deps.warn(
          `connector-hub: could not drop the event stream of entry "${entryId}" and connection "${connectionId}": ${messageOf(error)}`,
        )
      },
    )
  }

  const syncDrops = (): void => {
    for (const record of store.streams()) {
      if (assignedToEntry(record.entryId, record.connectionId)) continue
      dropStream(record.entryId, record.connectionId)
    }
  }

  const wantedStreams = (): Map<string, EventStreamSpec> => {
    const wanted = new Map<string, EventStreamSpec>()
    for (const subscription of [...subscriptions]) {
      let interests: ReturnType<EventSubscription["interests"]>
      try {
        interests = subscription.interests()
      } catch (error) {
        deps.warn(
          `connector-hub: an event subscription failed to list its interests: ${messageOf(error)}`,
        )
        continue
      }
      for (const interest of interests) {
        const context = contextOf(interest.target, interest.entryId)
        if (context === undefined) continue
        const usable = deps.gateway.usable(context.rule, context.item.values.accounts)
        for (const connectionId of new Set(usable)) {
          const key = streamKeyOf(interest.entryId, connectionId)
          if (wanted.has(key)) continue
          wanted.set(key, {
            entryId: interest.entryId,
            connectionId,
            connector: context.connector,
            rule: context.rule,
            source: context.source,
            settings: context.settings,
          })
        }
      }
    }
    return wanted
  }

  const sync = (): void => {
    if (closed) return
    syncDrops()
    poller.sync(wantedStreams())
  }

  const pruneNow = async (): Promise<void> => {
    try {
      const changed = await store.prune()
      if (changed.length > 0) notifyHealth()
    } catch (error) {
      deps.warn(`connector-hub: could not prune connector events: ${messageOf(error)}`)
    } finally {
      armPrune()
    }
  }

  const armPrune = (): void => {
    if (closed) return
    pruneCancel = deps.later(EVENT_PRUNE_INTERVAL_MS, () => {
      pruneCancel = () => {}
      void pruneNow().catch((error: unknown) => {
        deps.warn(`connector-hub: could not prune connector events: ${messageOf(error)}`)
      })
    })
  }

  armPrune()

  return {
    feed: {
      subscribe(subscription) {
        subscriptions.add(subscription)
        sync()
        return () => {
          if (subscriptions.delete(subscription)) sync()
        }
      },
      interestsChanged(_targetKind) {
        sync()
      },
      read(target, stream, afterSeq, limit) {
        if (!Number.isSafeInteger(afterSeq) || afterSeq < 0) {
          throw new Error("connector-hub: afterSeq must be a non-negative integer")
        }
        if (!Number.isSafeInteger(limit) || limit < 1) {
          throw new Error("connector-hub: limit must be a positive integer")
        }
        const context = contextOf(target, stream.entryId)
        if (context === undefined) return { records: [], next: afterSeq, gap: false }
        return store.read(stream, afterSeq, limit, scopeOf(context))
      },
      streams(target) {
        let resolved: ReturnType<ConnectorEntries["resolve"]>
        try {
          resolved = deps.entries.resolve(target)
        } catch {
          return []
        }
        const views: EventStreamView[] = []
        const seen = new Set<string>()
        for (const item of resolved.entries) {
          if (!item.active) continue
          const stored = deps.repository.entry(item.entry.id)
          if (stored === undefined) continue
          const built = deps.definitions.resolve(stored)
          if (built.state !== "built") continue
          const definition = built.definition
          if (definition.events === undefined || definition.accounts === undefined) continue
          const usable = deps.gateway.usable(definition.accounts, item.values.accounts)
          for (const connectionId of new Set(usable)) {
            const key = streamKeyOf(item.entry.id, connectionId)
            if (seen.has(key)) continue
            seen.add(key)
            const record = store.stream(item.entry.id, connectionId)
            const health: EventStreamHealth = poller.health(item.entry.id, connectionId)
            views.push({
              stream: { entryId: item.entry.id, connectionId },
              connector: definition.id,
              health,
              ...(record?.gap === undefined ? {} : { gap: record.gap }),
            })
          }
        }
        return views
      },
      subscribeHealth(listener: () => void): Disposer {
        healthListeners.add(listener)
        return () => {
          healthListeners.delete(listener)
        }
      },
    },
    sync,
    async dispose() {
      if (closed) return
      closed = true
      pruneCancel()
      pruneCancel = () => {}
      poller.dispose()
      subscriptions.clear()
      healthListeners.clear()
      dropPending.clear()
      await queue.idle()
    },
  }
}
