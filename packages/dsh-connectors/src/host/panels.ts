import type {
  AnyConnectorDefinition,
  ConnectorEntries,
  ConnectorPanels,
  Disposer,
  PanelView,
  TargetRef,
} from "../contract"
import { MAX_PANEL_STREAMS } from "../contract"
import type { ConnectorAttachments } from "./attachments"
import type { ConnectorRegistry } from "./connectors"
import type { DefinitionResolver } from "./definitions"
import type { TargetKindRegistry } from "./kinds"
import type { ReadinessKeeper } from "./readiness"
import type { ConnectorRepository } from "./repository"
import { capabilityKeys, connectorContext } from "./run"

export interface PanelsDeps {
  readonly repository: ConnectorRepository
  readonly definitions: DefinitionResolver
  readonly connectors: ConnectorRegistry
  readonly kinds: TargetKindRegistry
  readonly entries: ConnectorEntries
  readonly readiness: ReadinessKeeper
  readonly attachments: ConnectorAttachments
  readonly subscribe: (listener: () => void) => Disposer
  readonly warn: (message: string) => void
}

export interface PanelsRuntime {
  readonly panels: ConnectorPanels
  dispose(): void
}

interface HeldStream {
  readonly target: TargetRef
  readonly entryId: string
  readonly stream: string
  readonly lifetime: AbortController
}

function parsed<Up>(
  source: AsyncIterator<unknown>,
  parse: (item: unknown) => Up,
): AsyncIterable<Up> {
  const iterator: AsyncIterator<Up> = {
    async next() {
      const next = await source.next()
      return next.done ? next : { done: false, value: parse(next.value) }
    },
    async return() {
      await source.return?.()
      return { done: true, value: undefined }
    },
  }
  return { [Symbol.asyncIterator]: () => iterator }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createPanels(deps: PanelsDeps): PanelsRuntime {
  const listeners = new Set<(target: TargetRef) => void>()
  const followed = new Map<AnyConnectorDefinition, Disposer>()
  const held = new Set<HeldStream>()
  let closed = false
  let reaping = false

  const publish = (target: TargetRef): void => {
    for (const listener of [...listeners]) {
      try {
        listener(target)
      } catch (error) {
        deps.warn(`connector-hub: a panel listener failed: ${messageOf(error)}`)
      }
    }
  }

  const follow = (): void => {
    if (closed) return
    const current = deps.connectors.list().filter((definition) => definition.status !== undefined)
    const wanted = new Set(current)
    for (const [definition, dispose] of [...followed]) {
      if (wanted.has(definition)) continue
      followed.delete(definition)
      dispose()
    }
    for (const definition of current) {
      if (followed.has(definition)) continue
      const source = definition.status
      if (source === undefined) continue
      followed.set(
        definition,
        source.subscribe((target) => publish(target)),
      )
    }
  }

  const stillOpen = (stream: HeldStream): boolean => {
    const resolved = deps.entries.resolve(stream.target)
    const item = resolved.entries.find((candidate) => candidate.entry.id === stream.entryId)
    if (item === undefined || !item.active) return false
    return deps.readiness.readiness(stream.target, stream.entryId).state === "ready"
  }

  const reap = (): void => {
    if (closed || reaping || held.size === 0) return
    reaping = true
    try {
      const refreshed = new Set<string>()
      for (const stream of [...held]) {
        let open: boolean
        try {
          const key = `${stream.target.kind}\u0000${stream.target.id}`
          if (!refreshed.has(key)) {
            refreshed.add(key)
            deps.readiness.refresh(stream.target)
          }
          open = stillOpen(stream)
        } catch {
          open = false
        }
        if (!open) stream.lifetime.abort()
      }
    } catch (error) {
      deps.warn(`connector-hub: could not check the open panel streams: ${messageOf(error)}`)
    } finally {
      reaping = false
    }
  }

  follow()
  const stopChanges = deps.subscribe(() => {
    follow()
    reap()
    for (const view of deps.kinds.targets()) publish({ kind: view.kind, id: view.id })
  })
  const stopReadiness = deps.readiness.subscribe((target) => {
    reap()
    publish(target)
  })

  const builtOf = (entryId: string): AnyConnectorDefinition | undefined => {
    const stored = deps.repository.entry(entryId)
    if (stored === undefined) return undefined
    const resolved = deps.definitions.resolve(stored)
    return resolved.state === "built" ? resolved.definition : undefined
  }

  const panels: ConnectorPanels = {
    list(target) {
      deps.readiness.refresh(target)
      const resolved = deps.entries.resolve(target)
      const views: PanelView[] = []
      for (const item of resolved.entries) {
        if (!item.active) continue
        if (deps.readiness.readiness(target, item.entry.id).state !== "ready") continue
        const definition = builtOf(item.entry.id)
        if (definition?.panel === undefined) continue
        const status = definition.status?.read(target)
        views.push({
          entryId: item.entry.id,
          connector: definition.id,
          title: definition.panel.title,
          icon: definition.panel.icon,
          presentation: definition.panel.presentation,
          streams: definition.panel.streams.map((stream) => stream.name),
          ...(status === undefined ? {} : { status }),
        })
      }
      return views
    },
    async *open(request) {
      deps.readiness.refresh(request.target)
      const resolved = deps.entries.resolve(request.target)
      const item = resolved.entries.find((candidate) => candidate.entry.id === request.entryId)
      if (item === undefined) {
        throw new Error(
          `connector-hub: entry "${request.entryId}" is not visible to target "${request.target.kind}/${request.target.id}"`,
        )
      }
      if (!item.active) {
        throw new Error(
          `connector-hub: entry "${request.entryId}" is not active for target "${request.target.kind}/${request.target.id}"`,
        )
      }
      const definition = builtOf(request.entryId)
      if (definition === undefined) {
        throw new Error(`connector-hub: entry "${request.entryId}" has no connector definition`)
      }
      if (definition.panel === undefined) {
        throw new Error(`connector-hub: connector "${definition.id}" has no panel`)
      }
      const stream = definition.panel.streams.find((candidate) => candidate.name === request.stream)
      if (stream === undefined) {
        throw new Error(
          `connector-hub: connector "${definition.id}" has no stream "${request.stream}"`,
        )
      }
      if (deps.readiness.readiness(request.target, request.entryId).state !== "ready") {
        throw new Error(
          `connector-hub: connector "${definition.id}" is not ready for target "${request.target.kind}/${request.target.id}"`,
        )
      }
      const kind = deps.kinds.get(request.target.kind)
      if (kind === undefined) {
        throw new Error(`connector-hub: target kind "${request.target.kind}" is not registered`)
      }
      const target: TargetRef = { kind: request.target.kind, id: request.target.id }
      const openCount = [...held].filter(
        (stream) =>
          stream.target.kind === target.kind &&
          stream.target.id === target.id &&
          stream.entryId === request.entryId &&
          stream.stream === request.stream,
      ).length
      if (openCount >= MAX_PANEL_STREAMS) {
        throw new Error(
          `connector-hub: connector "${definition.id}" already has ${MAX_PANEL_STREAMS} streams open for stream "${request.stream}" in target "${target.kind}/${target.id}"`,
        )
      }
      const entry: HeldStream = {
        target,
        entryId: request.entryId,
        stream: request.stream,
        lifetime: new AbortController(),
      }
      held.add(entry)
      const signal = AbortSignal.any([request.signal, entry.lifetime.signal])
      const runLifetime = new AbortController()
      const allowed = capabilityKeys(definition)
      const targetView = resolved.target
      const contextFor = (signal: AbortSignal, lifetime: AbortSignal) =>
        connectorContext({
          kind,
          target: targetView,
          entry: item.entry,
          definition,
          settings: item.values.settings,
          allowed,
          signal,
          lifetime,
        })
      const source = request.uplink[Symbol.asyncIterator]()
      try {
        let attachment: unknown
        if (definition.attachment !== undefined) {
          const key = {
            target,
            entryId: request.entryId,
            connectorId: definition.id,
          }
          attachment = await deps.attachments.get(key, definition.attachment, (lifetime) =>
            contextFor(lifetime, lifetime),
          )
        }
        const context = contextFor(signal, runLifetime.signal)
        const uplink = parsed(source, stream.parse)
        for await (const output of stream.open({ ...context, uplink, attachment })) {
          if (signal.aborted) return
          yield output
        }
      } finally {
        runLifetime.abort()
        held.delete(entry)
        entry.lifetime.abort()
        await source.return?.()
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }

  return {
    panels,
    dispose() {
      if (closed) return
      closed = true
      stopChanges()
      stopReadiness()
      for (const stream of [...held]) stream.lifetime.abort()
      held.clear()
      for (const dispose of followed.values()) dispose()
      followed.clear()
      listeners.clear()
    },
  }
}
