import {
  type AnyConnectorDefinition,
  type AnyConnectorSource,
  CONTRACT_VERSION,
  type ConnectorCaller,
  type ConnectorEntry,
  type ConnectorHub,
  type Disposer,
  type TargetKind,
  type TargetRef,
} from "../contract"
import type { ResolutionEntry } from "../shared/resolution"
import type { ConnectionAccountsRuntime } from "./accounts/accounts"
import type { InlineApprovals } from "./approval"
import { type ApprovalAsks, createApprovalAsks } from "./approval-asks"
import { createConnectorAttachments } from "./attachments"
import { createConnectorRegistry } from "./connectors"
import { type ConsentStore, createConsentStore } from "./consents"
import { createDefinitionResolver } from "./definitions"
import { connectorOfEntry, createConnectorEntries } from "./entries"
import { createEntryImports } from "./entry-imports"
import { createEventFeed } from "./events/feed"
import { createExclusiveRuns } from "./exclusive"
import type { ConnectorFeedTables } from "./feed/domain"
import { type HostToolMount, mountHostSurface } from "./host-tools"
import { createInquiries } from "./inquiries/service"
import { createTargetKindRegistry, type TargetKindOperations } from "./kinds"
import { createMemo } from "./memo"
import { createPanels } from "./panels"
import { createPendingCalls } from "./pending-calls"
import { createPendingCallImport } from "./pending-imports"
import { createPipeline, type Pipeline } from "./pipeline"
import { createWriteQueue } from "./queue"
import { createReadiness } from "./readiness"
import type { ConnectorRepository } from "./repository"
import { createSettingChoices, type SettingChoicesLoader } from "./setting-choices"
import { createSettingsUpgrade } from "./settings-upgrade"
import { createSourceRegistry } from "./sources"
import { createTargetSurface, type SurfaceDeps } from "./surfaces"

export interface HubInsight {
  resolve(entry: ConnectorEntry): ResolutionEntry
  connectors(): readonly AnyConnectorDefinition[]
  source(sourceId: string): AnyConnectorSource | undefined
  kinds(): readonly TargetKind[]
}

export interface ConnectorHubDeps {
  readonly repository: ConnectorRepository
  readonly connections: (
    connectors: () => readonly AnyConnectorDefinition[],
  ) => ConnectionAccountsRuntime
  readonly inlineApprovals?: InlineApprovals | (() => InlineApprovals | undefined)
  readonly newId: () => string
  readonly newInquiryId?: () => string
  readonly feed: ConnectorFeedTables
  readonly now: () => number
  readonly later: (ms: number, work: () => void) => () => void
  readonly log: (message: string) => void
  readonly warn: (message: string) => void
}

export interface ConnectorHubRuntime {
  readonly hub: ConnectorHub
  readonly connections: ConnectionAccountsRuntime
  readonly consents: ConsentStore
  readonly insight: HubInsight
  readonly asks: ApprovalAsks
  readonly choices: SettingChoicesLoader
  mountHostSurface(
    kindId: string,
    tools: HostToolMount,
    caller?: (sessionId: string, signal: AbortSignal) => ConnectorCaller | undefined,
  ): Disposer
  dispose(): Promise<void>
}

export function createConnectorHub(deps: ConnectorHubDeps): ConnectorHubRuntime {
  const queue = createWriteQueue()
  const memo = createMemo()
  const listeners = new Set<() => void>()
  const notify = (): void => {
    memo.invalidate()
    for (const listener of [...listeners]) listener()
  }
  const subscribe = (listener: () => void): Disposer => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  const connectors = createConnectorRegistry({ onChange: notify })
  const connections = deps.connections(() => connectors.list())
  const gateway = connections.gateway
  const sources = createSourceRegistry({
    repository: deps.repository,
    queue,
    onChange: notify,
  })
  const consents = createConsentStore({
    repository: deps.repository,
    now: deps.now,
    onChange: notify,
  })
  const pending = createPendingCalls({
    repository: deps.repository,
    newId: deps.newId,
    now: deps.now,
  })
  const attachments = createConnectorAttachments({ warn: deps.warn })
  const exclusive = createExclusiveRuns()
  const asks = createApprovalAsks({ newId: deps.newId })

  let pipeline: Pipeline | undefined
  let surfaceDeps: SurfaceDeps | undefined
  const operations: TargetKindOperations = {
    surface(_kind: TargetKind, target) {
      if (surfaceDeps === undefined) throw new Error("connector-hub: the surface is not ready")
      return createTargetSurface(surfaceDeps, target)
    },
    runApproved(kind, run) {
      if (pipeline === undefined) throw new Error("connector-hub: the execution is not ready")
      return pipeline.runApproved(kind.id, run)
    },
  }
  const kinds = createTargetKindRegistry({
    repository: deps.repository,
    queue,
    onChange: notify,
    consents,
    pending,
    attachments,
    operations,
    memo,
    warn: deps.warn,
  })
  const definitions = createDefinitionResolver({
    sources,
    connectors,
    repository: deps.repository,
  })
  const entries = createConnectorEntries({
    repository: deps.repository,
    queue,
    sources,
    connectors,
    kinds,
    definitions,
    consents,
    pending,
    attachments,
    memo,
    newId: deps.newId,
    now: deps.now,
    onChange: notify,
    subscribe,
  })
  const settingsUpgrade = createSettingsUpgrade({
    repository: deps.repository,
    definitions,
    upgradable: (entry) => {
      const connector = connectorOfEntry(entry, sources)
      return connector !== undefined && connectors.get(connector)?.upgradeSettings !== undefined
    },
    queue,
    onChange: notify,
    warn: deps.warn,
  })
  const entryImports = createEntryImports({
    repository: deps.repository,
    queue,
    sources,
    connectors,
    kinds,
    newId: deps.newId,
    onChange: notify,
  })
  const pendingCallImports = createPendingCallImport({
    repository: deps.repository,
    queue,
    kinds,
    definitions,
    pending,
    now: deps.now,
  })
  const readiness = createReadiness({
    repository: deps.repository,
    definitions,
    connectors,
    kinds,
    entries,
    connections: gateway,
    consents,
    attachments,
    now: deps.now,
    later: deps.later,
    warn: deps.warn,
  })
  const events = createEventFeed({
    streams: deps.feed.streams,
    records: deps.feed.records,
    repository: deps.repository,
    entries,
    definitions,
    gateway,
    now: deps.now,
    later: deps.later,
    warn: deps.warn,
  })
  const panels = createPanels({
    repository: deps.repository,
    definitions,
    connectors,
    kinds,
    entries,
    readiness,
    attachments,
    subscribe,
    warn: deps.warn,
  })
  const inquiries = createInquiries({
    inquiries: deps.feed.inquiries,
    newId: deps.newInquiryId ?? deps.newId,
    now: deps.now,
    later: deps.later,
    warn: deps.warn,
  })
  const inlineApprovals =
    typeof deps.inlineApprovals === "function"
      ? deps.inlineApprovals
      : () => deps.inlineApprovals as InlineApprovals | undefined
  pipeline = createPipeline({
    repository: deps.repository,
    definitions,
    connectors,
    kinds,
    entries,
    connections: gateway,
    attachments,
    exclusive,
    pending,
    inlineApprovals,
    asks,
    memo,
    newId: deps.newId,
    now: deps.now,
    log: deps.log,
    warn: deps.warn,
  })
  surfaceDeps = { kinds, pipeline, subscribe, memo }
  let scheduledReadiness: (() => void) | undefined
  const scheduleReadiness = (): void => {
    if (scheduledReadiness !== undefined) return
    scheduledReadiness = deps.later(0, () => {
      scheduledReadiness = undefined
      readiness.sync()
    })
  }
  const connectionSubscription = gateway.subscribe(notify)
  const readinessSubscription = subscribe(scheduleReadiness)
  const upgradeSubscription = subscribe(() => settingsUpgrade.sync())
  const eventFeedSubscription = subscribe(() => events.sync())
  const readinessFeedSubscription = readiness.subscribe(() => events.sync())
  const readinessView = {
    readiness(target: TargetRef, entryId: string) {
      readiness.refresh(target)
      return readiness.readiness(target, entryId)
    },
    retry(target: TargetRef, entryId: string) {
      readiness.refresh(target)
      return readiness.retry(target, entryId)
    },
    subscribe: readiness.subscribe,
  }
  const hub: ConnectorHub = {
    contract: CONTRACT_VERSION,
    registerConnector: (definition) => connectors.register(definition),
    registerProvider: (provider) => connections.providers.register(provider),
    registerSource: (source) => sources.register(source),
    registerTargetKind: (kind) => kinds.register(kind),
    catalog: () => connectors.catalog(),
    sources: () => sources.list(),
    targets: () => kinds.targets(),
    entries,
    imports: {
      entry: entryImports,
      pendingCall: pendingCallImports,
      connection: connections.imports.connection,
      client: connections.imports.client,
    },
    accounts: connections.accounts,
    readiness: readinessView,
    consents,
    events: events.feed,
    inquiries: inquiries.inquiries,
    panels: panels.panels,
  }
  const hostMounts = new Set<() => void>()
  return {
    hub,
    connections,
    consents,
    insight: {
      resolve: (entry) => definitions.resolve(entry),
      connectors: () => connectors.list(),
      source: (sourceId) => sources.get(sourceId),
      kinds: () => kinds.list(),
    },
    asks,
    choices: createSettingChoices({ gateway, later: deps.later }),
    mountHostSurface(kindId, tools, caller) {
      const dispose = mountHostSurface({
        kindId,
        kinds,
        pipeline: pipeline as Pipeline,
        subscribe,
        tools,
        ...(caller === undefined ? {} : { caller }),
      })
      hostMounts.add(dispose)
      return () => {
        if (!hostMounts.delete(dispose)) return
        dispose()
      }
    },
    async dispose() {
      upgradeSubscription()
      eventFeedSubscription()
      readinessFeedSubscription()
      await events.dispose()
      await inquiries.dispose()
      await queue.idle()
      connectionSubscription()
      readinessSubscription()
      scheduledReadiness?.()
      scheduledReadiness = undefined
      readiness.dispose()
      panels.dispose()
      for (const dispose of [...hostMounts]) dispose()
      hostMounts.clear()
      kinds.disposeAll()
      await attachments.dispose()
      await connections.dispose()
      listeners.clear()
    },
  }
}
