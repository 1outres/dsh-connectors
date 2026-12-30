import type {
  AnyConnectorDefinition,
  ConnectorContext,
  ConnectorEntries,
  ConnectorEntryView,
  ConnectorReadiness,
  ConnectorReadinessView,
  ConnectorSettingValues,
  Disposer,
  EntryBlock,
  PreparationStage,
  ResolvedEntry,
  ResolvedTarget,
  TargetKind,
  TargetRef,
  TargetView,
} from "../contract"
import { canonicalJson } from "../shared/json"
import type { ConnectorAttachments } from "./attachments"
import type { ConnectionGateway } from "./connection-gateway"
import type { ConnectorRegistry } from "./connectors"
import type { ConsentStore } from "./consents"
import { needsConsent } from "./consents"
import type { DefinitionResolver } from "./definitions"
import type { TargetKindRegistry } from "./kinds"
import type { ConnectorRepository } from "./repository"
import { connectorContext } from "./run"

export interface ReadinessDeps {
  readonly repository: ConnectorRepository
  readonly definitions: DefinitionResolver
  readonly connectors: ConnectorRegistry
  readonly kinds: TargetKindRegistry
  readonly entries: ConnectorEntries
  readonly connections: ConnectionGateway
  readonly consents: ConsentStore
  readonly attachments: ConnectorAttachments
  readonly now: () => number
  readonly later: (ms: number, work: () => void) => () => void
  readonly warn: (message: string) => void
  readonly retryMs?: number
  readonly maxRetryMs?: number
}

export interface ReadinessKeeper extends ConnectorReadinessView {
  refresh(target: TargetRef): void
  sync(): void
  dispose(): void
}

interface LocatedTarget {
  readonly target: TargetRef
  readonly view: TargetView
  readonly kind: TargetKind
  readonly resolved: ResolvedTarget
}

interface Job {
  readonly key: string
  readonly controller: AbortController
  readonly lifetime: AbortController
}

interface Entry {
  readiness: ConnectorReadiness
  prepared?: string
  started: boolean
  running?: Job
  queued?: string
  failures: number
  failedKey?: string
  cancelRetry?: () => void
  last?: {
    readonly target: TargetView
    readonly kind: TargetKind
    readonly entry: ConnectorEntryView
    readonly definition: AnyConnectorDefinition
    readonly settings: ConnectorSettingValues
  }
}

const DISABLED: ConnectorReadiness = { state: "disabled" }
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function reasonOfBlock(block: EntryBlock): string {
  switch (block.kind) {
    case "source-missing":
      return `the source "${block.source}" is not registered`
    case "build-problem":
      return `the connector could not be built: ${block.problem.en}`
    case "target-kind":
      return `the connector only works in target kinds: ${block.allowed.join(", ")}`
    case "capabilities":
      return `the target lacks the capabilities: ${block.missing.join(", ")}`
    case "requirements-missing":
      return `it needs connectors that are not installed: ${block.connectors.join(", ")}`
    case "requirements-off":
      return `it needs connectors that are off: ${block.connectors.join(", ")}`
    case "session-class":
      return `the connector only works in the "${block.sessionClass}" session`
    case "admission":
      return block.reason.en
    case "conflict":
      return `the connector is added more than once: ${block.entries.join(", ")}`
  }
}

function requirementBlocks(block: EntryBlock): boolean {
  return block.kind === "requirements-missing" || block.kind === "requirements-off"
}

export function createReadiness(deps: ReadinessDeps): ReadinessKeeper {
  const retryMs = deps.retryMs ?? 5_000
  const maxRetryMs = deps.maxRetryMs ?? 300_000
  const states = new Map<string, Entry>()
  const queues = new Map<string, Promise<void>>()
  const listeners = new Set<(target: TargetRef, entryId: string) => void>()
  let closed = false

  const targetKey = (target: TargetRef) => `${target.kind}\u0000${target.id}`
  const keyOf = (target: TargetRef, entryId: string) =>
    `${target.kind}\u0000${target.id}\u0000${entryId}`

  const entryOf = (target: TargetRef, entryId: string): Entry => {
    const key = keyOf(target, entryId)
    let entry = states.get(key)
    if (entry === undefined) {
      entry = { readiness: DISABLED, started: false, failures: 0 }
      states.set(key, entry)
    }
    return entry
  }

  const locate = (target: TargetRef): LocatedTarget | undefined => {
    const kind = deps.kinds.get(target.kind)
    if (kind === undefined) return undefined
    try {
      const resolved = deps.entries.resolve(target)
      return { target, view: resolved.target, kind, resolved }
    } catch {
      return undefined
    }
  }

  const builtOf = (entry: ResolvedEntry): AnyConnectorDefinition | undefined => {
    const stored = deps.repository.entry(entry.entry.id)
    if (stored === undefined) return undefined
    const resolved = deps.definitions.resolve(stored)
    return resolved.state === "built" ? resolved.definition : undefined
  }

  const dependentsOf = (resolved: ResolvedTarget, connectorId: string): readonly string[] =>
    resolved.entries.flatMap((entry) => {
      const definition = builtOf(entry)
      return definition?.requires?.connectors?.includes(connectorId) === true
        ? [entry.entry.id]
        : []
    })

  const notify = (target: TargetRef, entryId: string): void => {
    for (const listener of [...listeners]) {
      try {
        listener(target, entryId)
      } catch (error) {
        deps.warn(`connector-hub: a readiness listener failed: ${messageOf(error)}`)
      }
    }
  }

  const set = (
    target: TargetRef,
    entryId: string,
    connectorId: string | undefined,
    next: ConnectorReadiness,
    located?: LocatedTarget,
  ): void => {
    const entry = entryOf(target, entryId)
    if (JSON.stringify(entry.readiness) === JSON.stringify(next)) return
    const wasReady = entry.readiness.state === "ready"
    entry.readiness = next
    if (wasReady && next.state !== "ready") {
      void deps.attachments.releaseTargetEntry(target, entryId).catch((error: unknown) => {
        deps.warn(`connector-hub: could not release a connector resource: ${messageOf(error)}`)
      })
    }
    notify(target, entryId)
    if (connectorId === undefined) return
    const context = located ?? locate(target)
    if (context === undefined) return
    for (const dependent of dependentsOf(context.resolved, connectorId)) {
      if (dependent !== entryId) consider(context, dependent)
    }
  }

  const stateOf = (target: TargetRef, entryId: string): ConnectorReadiness =>
    states.get(keyOf(target, entryId))?.readiness ?? DISABLED

  const cancelRetry = (entry: Entry) => {
    entry.cancelRetry?.()
    entry.cancelRetry = undefined
    entry.failedKey = undefined
  }

  const abortJob = (entry: Entry) => {
    entry.running?.controller.abort()
    entry.running?.lifetime.abort()
  }

  const halt = (entry: Entry) => {
    abortJob(entry)
    cancelRetry(entry)
    entry.queued = undefined
    entry.prepared = undefined
  }

  const preparing = (entry: Entry, stage: PreparationStage): ConnectorReadiness => {
    const current = entry.readiness
    if (current.state !== "preparing") return { state: "preparing", since: stage.since, stage }
    const same =
      JSON.stringify({ ...current.stage, since: 0 }) === JSON.stringify({ ...stage, since: 0 })
    return {
      state: "preparing",
      since: current.since,
      stage: same ? current.stage : stage,
    }
  }

  const ready = (entry: Entry): ConnectorReadiness =>
    entry.readiness.state === "ready" ? entry.readiness : { state: "ready", since: deps.now() }

  const enqueue = (target: TargetRef, work: () => Promise<void>) => {
    const key = targetKey(target)
    const previous = queues.get(key) ?? Promise.resolve()
    const next = previous.then(work).catch((error: unknown) => {
      deps.warn(
        `connector-hub: a connector preparation of target "${target.kind}/${target.id}" failed unexpectedly: ${messageOf(error)}`,
      )
    })
    queues.set(key, next)
    void next.then(() => {
      if (queues.get(key) === next) queues.delete(key)
    })
  }

  const contextFor = (
    last: NonNullable<Entry["last"]>,
    signal: AbortSignal,
    lifetime: AbortSignal,
  ): ConnectorContext =>
    connectorContext({
      kind: last.kind,
      target: last.target,
      entry: last.entry,
      definition: last.definition,
      settings: last.settings,
      allowed: last.definition.requires?.capabilities ?? [],
      signal,
      lifetime,
    })

  const unprepare = (target: TargetRef, last: NonNullable<Entry["last"]>) => {
    const preparation = last.definition.preparation
    if (preparation?.unprepare === undefined) return
    const undo = preparation.unprepare
    enqueue(target, async () => {
      if (closed) return
      const controller = new AbortController()
      const lifetime = new AbortController()
      const context = contextFor(last, controller.signal, lifetime.signal)
      try {
        await undo.call(preparation, context)
      } catch (error) {
        deps.warn(
          `connector-hub: connector "${last.definition.id}" could not undo its preparation: ${messageOf(error)}`,
        )
      } finally {
        lifetime.abort()
      }
    })
  }

  const prepare = (
    target: TargetRef,
    last: NonNullable<Entry["last"]>,
    entry: Entry,
    key: string,
  ) => {
    const preparation = last.definition.preparation
    if (preparation === undefined) return
    entry.queued = key
    enqueue(target, async () => {
      if (closed || entry.queued !== key) return
      const controller = new AbortController()
      const job: Job = { key, controller, lifetime: new AbortController() }
      entry.running = job
      const current = () => !closed && entry.running === job && !controller.signal.aborted
      try {
        const context = contextFor(last, controller.signal, job.lifetime.signal)
        set(
          target,
          last.entry.id,
          last.definition.id,
          preparing(entry, { kind: "running", since: deps.now() }),
        )
        await preparation.prepare(context, (step) => {
          if (!current() || entry.readiness.state !== "preparing") return
          set(
            target,
            last.entry.id,
            last.definition.id,
            preparing(entry, { kind: "running", step, since: deps.now() }),
          )
        })
        if (!current()) return
        if (needsConsent(deps.consents, last.entry.id).length > 0) {
          set(target, last.entry.id, last.definition.id, consentState(deps.consents, last.entry.id))
          return
        }
        entry.prepared = key
        entry.started = true
        entry.failures = 0
        set(target, last.entry.id, last.definition.id, { state: "ready", since: deps.now() })
      } catch (error) {
        if (!current()) return
        entry.started = true
        if (needsConsent(deps.consents, last.entry.id).length > 0) {
          set(target, last.entry.id, last.definition.id, consentState(deps.consents, last.entry.id))
          return
        }
        entry.failures += 1
        const delay = Math.min(retryMs * 2 ** (entry.failures - 1), maxRetryMs)
        const reason = messageOf(error)
        const at = deps.now()
        deps.warn(
          `connector-hub: connector "${last.definition.id}" could not be prepared (retrying in ${Math.round(delay / 1000)} s): ${reason}`,
        )
        entry.failedKey = key
        entry.cancelRetry = deps.later(delay, () => {
          entry.cancelRetry = undefined
          entry.failedKey = undefined
          evaluate(target, last.entry.id)
        })
        set(target, last.entry.id, last.definition.id, {
          state: "failed",
          reason,
          at,
          retryAt: at + delay,
        })
      } finally {
        job.lifetime.abort()
        if (entry.running === job) entry.running = undefined
        if (entry.queued === key) entry.queued = undefined
        if (!closed) evaluate(target, last.entry.id)
      }
    })
  }

  const requirementState = (
    target: TargetRef,
    definition: AnyConnectorDefinition,
    resolved: ResolvedTarget,
  ):
    | { readonly kind: "ready"; readonly key: string }
    | { readonly kind: "waiting"; readonly connectors: readonly string[] } => {
    const required = definition.requires?.connectors ?? []
    const waiting: string[] = []
    const keys: string[] = []
    for (const id of required) {
      const requiredEntry = resolved.entries.find(
        (candidate) => candidate.active && candidate.entry.connector === id,
      )
      const name = deps.connectors.get(id)?.name.en ?? id
      if (requiredEntry === undefined) {
        waiting.push(name)
        continue
      }
      const state = stateOf(target, requiredEntry.entry.id)
      if (state.state !== "ready") {
        waiting.push(name)
      } else {
        keys.push(`${id}@${state.since}`)
      }
    }
    if (waiting.length > 0) return { kind: "waiting", connectors: waiting }
    return { kind: "ready", key: keys.join(",") }
  }

  const consentState = (consents: ConsentStore, entryId: string): ConnectorReadiness => {
    const pending = needsConsent(consents, entryId)
    const request = pending[0]
    const what = request === undefined ? "a process" : `"${request.argv.join(" ")}"`
    return {
      state: "unavailable",
      cause: "consent",
      reason: `the user must allow running ${what} for this connector`,
    }
  }

  const consider = (located: LocatedTarget, entryId: string): void => {
    if (closed) return
    const target = located.target
    const candidate = located.resolved.entries.find((item) => item.entry.id === entryId)
    if (candidate === undefined) {
      removeState(target, entryId, true)
      return
    }
    const entry = entryOf(target, entryId)
    const definition = builtOf(candidate)
    if (definition === undefined || !candidate.switch.on) {
      disableState(
        target,
        candidate.entry.id,
        entry,
        definition?.id ?? candidate.entry.connector,
        located,
      )
      return
    }
    entry.last = {
      target: located.view,
      kind: located.kind,
      entry: candidate.entry,
      definition,
      settings: candidate.values.settings,
    }
    const blocked = candidate.blocks.filter((block) => !requirementBlocks(block))
    if (blocked.length > 0) {
      halt(entry)
      set(
        target,
        entryId,
        definition.id,
        {
          state: "unavailable",
          cause: "blocked",
          reason: reasonOfBlock(blocked[0] as EntryBlock),
        },
        located,
      )
      return
    }
    if (definition.accounts !== undefined) {
      const ids = candidate.values.accounts
      const usable = deps.connections.usable(definition.accounts, ids)
      if (usable.length === 0) {
        halt(entry)
        set(
          target,
          entryId,
          definition.id,
          {
            state: "unavailable",
            cause: "accounts",
            reason: accountReason(deps.connections, ids),
          },
          located,
        )
        return
      }
    }
    if (needsConsent(deps.consents, entryId).length > 0) {
      halt(entry)
      set(target, entryId, definition.id, consentState(deps.consents, entryId), located)
      return
    }
    const generation = located.kind.generation?.(target)
    if (generation !== undefined && typeof generation === "object") {
      halt(entry)
      set(
        target,
        entryId,
        definition.id,
        {
          state: "unavailable",
          cause: "environment",
          reason: generation.unavailable,
        },
        located,
      )
      return
    }
    if (located.kind.generation !== undefined && generation === undefined) {
      halt(entry)
      set(
        target,
        entryId,
        definition.id,
        {
          state: "unavailable",
          cause: "environment",
          reason: `the environment of ${located.view.title} is not ready`,
        },
        located,
      )
      return
    }
    const requirement = requirementState(target, definition, located.resolved)
    if (requirement.kind === "waiting") {
      halt(entry)
      set(
        target,
        entryId,
        definition.id,
        preparing(entry, {
          kind: "requirements",
          connectors: requirement.connectors,
          since: deps.now(),
        }),
        located,
      )
      return
    }
    if (definition.preparation === undefined) {
      set(target, entryId, definition.id, ready(entry), located)
      return
    }
    const key = `${generation ?? ""}\u0000${canonicalJson(candidate.values.settings)}\u0000${requirement.key}\u0000${deps.consents.version(entryId)}`
    if (entry.prepared === key) {
      set(target, entryId, definition.id, ready(entry), located)
      return
    }
    if (entry.queued === key || entry.failedKey === key) return
    abortJob(entry)
    cancelRetry(entry)
    entry.prepared = undefined
    set(
      target,
      entryId,
      definition.id,
      preparing(entry, { kind: "queued", since: deps.now() }),
      located,
    )
    prepare(target, entry.last, entry, key)
  }

  const evaluate = (target: TargetRef, entryId: string): void => {
    if (closed) return
    const located = locate(target)
    if (located === undefined) {
      removeState(target, entryId, false)
      return
    }
    consider(located, entryId)
  }

  const removeState = (target: TargetRef, entryId: string, present: boolean): void => {
    const key = keyOf(target, entryId)
    const entry = states.get(key)
    if (entry === undefined) return
    halt(entry)
    states.delete(key)
    const wasReady = entry.readiness.state === "ready"
    if (present && entry.started && entry.last !== undefined) unprepare(target, entry.last)
    if (wasReady) {
      void deps.attachments.releaseTargetEntry(target, entryId).catch((error: unknown) => {
        deps.warn(`connector-hub: could not release a connector resource: ${messageOf(error)}`)
      })
    }
  }

  const disableState = (
    target: TargetRef,
    entryId: string,
    entry: Entry,
    connectorId: string | undefined,
    located: LocatedTarget,
  ): void => {
    halt(entry)
    entry.prepared = undefined
    entry.failures = 0
    if (entry.started && entry.last !== undefined) unprepare(target, entry.last)
    entry.started = false
    set(target, entryId, connectorId, DISABLED, located)
  }

  const entryIdOfKey = (key: string): { readonly target: TargetRef; readonly entryId: string } => {
    const [kind, id, entryId] = key.split("\u0000")
    return { target: { kind: kind ?? "", id: id ?? "" }, entryId: entryId ?? "" }
  }

  const removeStatesOfTarget = (target: TargetRef): void => {
    const prefix = `${targetKey(target)}\u0000`
    for (const key of [...states.keys()]) {
      if (!key.startsWith(prefix)) continue
      removeState(target, key.slice(prefix.length), false)
    }
  }

  const refresh = (target: TargetRef): void => {
    if (closed) return
    const located = locate(target)
    if (located === undefined) {
      removeStatesOfTarget(target)
      return
    }
    const current = new Set(located.resolved.entries.map((candidate) => candidate.entry.id))
    const prefix = `${targetKey(target)}\u0000`
    for (const key of [...states.keys()]) {
      if (!key.startsWith(prefix)) continue
      const entryId = key.slice(prefix.length)
      if (current.has(entryId)) continue
      removeState(target, entryId, true)
    }
    for (const candidate of located.resolved.entries) consider(located, candidate.entry.id)
  }

  const sync = (): void => {
    if (closed) return
    const locatedTargets: LocatedTarget[] = []
    for (const view of deps.kinds.targets()) {
      const located = locate({ kind: view.kind, id: view.id })
      if (located !== undefined) locatedTargets.push(located)
    }
    const byTarget = new Map(
      locatedTargets.map((located) => [targetKey(located.target), located] as const),
    )
    const current = new Set<string>()
    for (const located of locatedTargets) {
      for (const candidate of located.resolved.entries) {
        current.add(keyOf(located.target, candidate.entry.id))
      }
    }
    for (const key of [...states.keys()]) {
      if (current.has(key)) continue
      const { target, entryId } = entryIdOfKey(key)
      removeState(target, entryId, byTarget.has(targetKey(target)))
    }
    for (const located of locatedTargets) {
      for (const candidate of located.resolved.entries) {
        consider(located, candidate.entry.id)
      }
    }
  }

  return {
    readiness(target, entryId) {
      return stateOf(target, entryId)
    },
    retry(target, entryId) {
      const entry = states.get(keyOf(target, entryId))
      if (closed || entry === undefined || entry.readiness.state !== "failed") {
        return Promise.resolve()
      }
      cancelRetry(entry)
      entry.failures = 0
      evaluate(target, entryId)
      return Promise.resolve()
    },
    subscribe(listener: (target: TargetRef, entryId: string) => void): Disposer {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    refresh,
    sync,
    dispose() {
      if (closed) return
      closed = true
      for (const entry of states.values()) {
        abortJob(entry)
        cancelRetry(entry)
      }
      listeners.clear()
    },
  }
}

function accountReason(connections: ConnectionGateway, ids: readonly string[]): string {
  if (ids.length === 0) return "the connector needs an account, and no account is assigned"
  const details = ids
    .map((id) => {
      const info = connections.info(id)
      return info === undefined ? id : `${info.label} (${info.status})`
    })
    .join(", ")
  return `the connector needs an account, and no assigned account can be used now: ${details}`
}
