import type {
  Admission,
  AdmissionRequest,
  AnyConnectorDefinition,
  Capabilities,
  CapabilityKey,
  CapabilityScope,
  ConnectorEntry,
  ConnectorScope,
  ConnectorSettingField,
  ConnectorTool,
  EntryValues,
  EscalationRequest,
  EventRecord,
  Inquiry,
  NewEntry,
  Permission,
  SessionClass,
  SourceHandle,
  TargetKind,
  TargetKindHandle,
  TargetRef,
  TargetView,
  ToolPermissionDefault,
} from "../../src/contract"
import { defineConnector } from "../../src/contract"
import {
  type ConnectionAccountsRuntime,
  createConnectionAccounts,
} from "../../src/host/accounts/accounts"
import type { CredentialFetch } from "../../src/host/accounts/credential-http"
import type { ClientRecord, ConnectionRecord, RemovalRecord } from "../../src/host/accounts/domain"
import type { OAuthFetch } from "../../src/host/accounts/oauth"
import type { InlineApprovals } from "../../src/host/approval"
import { catalogSource } from "../../src/host/catalog-source"
import type { ConnectionGateway } from "../../src/host/connection-gateway"
import type {
  ConsentRecord,
  EntryOverrideRecord,
  EntryStateRecord,
  PendingCallRecord,
} from "../../src/host/domain"
import type { EventStreamRecord } from "../../src/host/events/domain"
import type { ConnectorFeedTables } from "../../src/host/feed/domain"
import { type ConnectorHubRuntime, createConnectorHub } from "../../src/host/hub"
import { createWriteQueue } from "../../src/host/queue"
import {
  type ConnectorRepository,
  type ConnectorTable,
  createConnectorRepository,
} from "../../src/host/repository"
import { memoryCredentials } from "./accounts"

function table<V>(map: Map<string, V>): ConnectorTable<V> {
  return {
    get: (key) => map.get(key),
    entries: () => map.entries(),
    put: async (key, value) => {
      map.set(key, value)
    },
    delete: async (key) => map.delete(key),
  }
}

export interface HubFixture {
  readonly runtime: ConnectorHubRuntime
  readonly hub: ConnectorHubRuntime["hub"]
  readonly entries: Map<string, ConnectorEntry>
  readonly states: Map<string, EntryStateRecord>
  readonly overrides: Map<string, EntryOverrideRecord>
  readonly pendingCalls: Map<string, PendingCallRecord>
  readonly consentRecords: Map<string, ConsentRecord>
  readonly connectionRecords: Map<string, ConnectionRecord>
  readonly clientRecords: Map<string, ClientRecord>
  readonly removalRecords: Map<string, RemovalRecord>
  readonly credentials: ReturnType<typeof memoryCredentials>
  readonly feed: ConnectorFeedTables
  close(): Promise<void>
}

function fakeAccountsRuntime(gateway: ConnectionGateway): ConnectionAccountsRuntime {
  const unavailable = async (): Promise<never> => {
    throw new Error("connection imports are not available with a fake gateway")
  }
  return {
    gateway,
    providers: {
      register: () => () => {},
    },
    accounts: {},
    imports: { connection: unavailable, client: unavailable },
    dispose: async () => {},
  } as unknown as ConnectionAccountsRuntime
}

export function hubFixture(
  options: {
    readonly newId?: () => string
    readonly now?: () => number
    readonly later?: (ms: number, work: () => void) => () => void
    readonly connections?: ConnectionGateway
    readonly inlineApprovals?: InlineApprovals | (() => InlineApprovals | undefined)
    readonly log?: (message: string) => void
    readonly warn?: (message: string) => void
    readonly feed?: ConnectorFeedTables
    readonly newInquiryId?: () => string
    readonly wrapRepository?: (repository: ConnectorRepository) => ConnectorRepository
    readonly credentialRecords?: ReturnType<typeof memoryCredentials>
    readonly oauthFetch?: OAuthFetch
    readonly credentialFetch?: CredentialFetch
  } = {},
): HubFixture {
  const entries = new Map<string, ConnectorEntry>()
  const states = new Map<string, EntryStateRecord>()
  const overrides = new Map<string, EntryOverrideRecord>()
  const pendingCalls = new Map<string, PendingCallRecord>()
  const consentRecords = new Map<string, ConsentRecord>()
  const connectionRecords = new Map<string, ConnectionRecord>()
  const clientRecords = new Map<string, ClientRecord>()
  const removalRecords = new Map<string, RemovalRecord>()
  const streamRecords = new Map<string, EventStreamRecord>()
  const eventRecords = new Map<string, EventRecord>()
  const inquiryRecords = new Map<string, Inquiry>()
  let counter = 0
  let connectionCounter = 0
  let attemptCounter = 0
  const now = options.now ?? (() => 1_000)
  const later = options.later ?? (() => () => {})
  const warn = options.warn ?? (() => {})
  const credentials = options.credentialRecords ?? memoryCredentials()
  const newId = options.newId ?? (() => `entry-${++counter}`)
  const feed = options.feed ?? {
    streams: table(streamRecords),
    records: table(eventRecords),
    inquiries: table(inquiryRecords),
  }
  const base = createConnectorRepository({
    entries: table(entries),
    states: table(states),
    overrides: table(overrides),
    pendingCalls: table(pendingCalls),
    consents: table(consentRecords),
  })
  const runtime = createConnectorHub({
    repository: options.wrapRepository === undefined ? base : options.wrapRepository(base),
    newId,
    newInquiryId: options.newInquiryId ?? newId,
    now,
    later,
    log: options.log ?? (() => {}),
    warn,
    feed,
    ...(options.inlineApprovals === undefined ? {} : { inlineApprovals: options.inlineApprovals }),
    connections:
      options.connections === undefined
        ? (connectors) =>
            createConnectionAccounts({
              queue: createWriteQueue(),
              connections: table(connectionRecords),
              clients: table(clientRecords),
              removals: table(removalRecords),
              connectors,
              credentials,
              credentialsReady: () => true,
              oauthFetch:
                options.oauthFetch ??
                (async () => {
                  throw new Error("no OAuth in hub tests")
                }),
              credentialFetch:
                options.credentialFetch ??
                (async () => {
                  throw new Error("no HTTP in hub tests")
                }),
              now,
              newConnectionId: () => `conn-${++connectionCounter}`,
              newAttemptId: () => `att-${++attemptCounter}`,
              secret: () => `secret-${++connectionCounter}`,
              challenge: (verifier) => verifier,
              later,
              deadline: () => new AbortController().signal,
              warn,
            })
        : () => fakeAccountsRuntime(options.connections as ConnectionGateway),
  })
  return {
    runtime,
    hub: runtime.hub,
    entries,
    states,
    overrides,
    pendingCalls,
    consentRecords,
    connectionRecords,
    clientRecords,
    removalRecords,
    credentials,
    feed,
    close: () => runtime.dispose(),
  }
}

export const tool = (
  name: string,
  permission: ToolPermissionDefault = { default: "allow" },
): ConnectorTool => ({
  name,
  description: `The ${name} tool.`,
  inputSchema: { type: "object" },
  permission,
  preview: () => ({ title: name, fields: [] }),
  execute: async () => ({ text: name }),
})

export function connector(
  id: string,
  over: Partial<Parameters<typeof defineConnector>[0]> = {},
): AnyConnectorDefinition {
  return defineConnector({
    id,
    name: { en: id },
    description: { en: `The ${id} connector.` },
    icon: { kind: "builtin", name: "book" },
    tools: [tool("search")],
    ...over,
  })
}

export const modeField: ConnectorSettingField = {
  key: "mode",
  kind: "toggle",
  label: { en: "Mode" },
  agent: { note: "Turns the mode on.", change: "free" },
  default: true,
}

export const wikiDefinition = (
  over: Partial<Parameters<typeof defineConnector>[0]> = {},
): AnyConnectorDefinition =>
  connector("wiki", {
    settings: [modeField],
    tools: [
      tool("search", { default: "allow", byTargetKind: { bot: "ask" } }),
      tool("edit", { default: "disallow" }),
    ],
    ...over,
  })

export const emptyValues = (over: Partial<EntryValues> = {}): EntryValues => ({
  accounts: [],
  settings: {},
  permissions: {},
  ...over,
})

export function target(id: string, kind = "bot"): TargetView {
  return { kind, id, title: `${kind} ${id}` }
}

export interface TargetKindOptions {
  readonly id: string
  readonly ownsScope?: boolean
  readonly surface?: TargetKind["surface"]
  readonly approval?: TargetKind["approval"]
  readonly targets?: readonly TargetView[]
  readonly capabilities?: readonly CapabilityKey[]
  readonly open?: (key: CapabilityKey, scope: CapabilityScope) => unknown
  readonly generation?: (target: TargetRef) => string | undefined
  readonly subscribe?: (listener: () => void) => () => void
  readonly sessionClasses?: readonly SessionClass[]
  readonly admit?: (request: AdmissionRequest) => Admission
  readonly escalate?: (request: EscalationRequest) => Permission
}

export function targetKind(options: TargetKindOptions): TargetKind {
  const ownsScope = options.ownsScope ?? true
  return {
    id: options.id,
    name: { en: options.id },
    ownsScope,
    surface: options.surface ?? { kind: "self" },
    approval: options.approval ?? { kind: "inline" },
    ...(options.sessionClasses === undefined ? {} : { sessionClasses: options.sessionClasses }),
    list: () => options.targets ?? [],
    subscribe: options.subscribe ?? (() => () => {}),
    capabilities: () => ({
      keys: options.capabilities ?? [],
      open: <K extends CapabilityKey>(key: K, scope: CapabilityScope): Capabilities[K] => {
        if (options.open === undefined) throw new Error("test capabilities do not open")
        return options.open(key, scope) as Capabilities[K]
      },
    }),
    ...(options.admit === undefined ? {} : { admit: options.admit }),
    ...(options.escalate === undefined ? {} : { escalate: options.escalate }),
    ...(options.generation === undefined ? {} : { generation: options.generation }),
  }
}

export interface EntrySetup {
  readonly fixture: HubFixture
  readonly hub: ConnectorHubRuntime["hub"]
  readonly kind: TargetKindHandle
  readonly bot1: TargetView
  readonly bot2: TargetView
  readonly wiki: AnyConnectorDefinition
  readonly catalog: SourceHandle
}

export function entrySetup(options: Parameters<typeof hubFixture>[0] = {}): EntrySetup {
  const fixture = hubFixture(options)
  const wiki = wikiDefinition()
  const catalog = fixture.hub.registerSource(catalogSource)
  fixture.hub.registerConnector(wiki)
  fixture.hub.registerConnector(connector("other"))
  const bot1 = target("b1")
  const bot2 = target("b2")
  const kind = fixture.hub.registerTargetKind(
    targetKind({ id: "bot", ownsScope: true, targets: [bot1, bot2] }),
  )
  return { fixture, hub: fixture.hub, kind, bot1, bot2, wiki, catalog }
}

export const addCatalogEntry = async (
  setup: EntrySetup,
  connectorId: string,
  scope: ConnectorScope = { kind: "global" },
  over: Partial<Pick<NewEntry, "base" | "initially">> = {},
) => {
  const result = await setup.hub.entries.add({
    source: { id: "catalog", input: { connector: connectorId } },
    scope,
    base: emptyValues(),
    ...over,
  })
  if (!result.ok) throw new Error(JSON.stringify(result.refusal))
  return result.entry
}
