import type {
  ConnectionAttemptDetail,
  ConnectionAttemptView,
  ConnectionAuthorization,
  ConnectionAuthorizeRequest,
  ConnectionBeginRequest,
  ConnectionProviderView,
  ConnectionRemoval,
  ConnectionStepAnswer,
  ConnectionsSnapshot,
  ConnectionView,
  ConnectorJson,
  CredentialConnectRequest,
  CredentialConnectResult,
  OAuthClientChange,
  TargetRef,
} from "../contract"
import type {
  AsksSnapshot,
  EntryEdit,
  HubOverview,
  HubPage,
  HubResult,
  InquiriesSnapshot,
  InquiryReply,
  NewEntryRequest,
  PageSubject,
  SettingChoicesView,
} from "./hub-views"
import type {
  McpAcceptResult,
  McpEntryWatch,
  McpLoadRequest,
  McpToolPermissions,
} from "./mcp-views"

export const REMOTE_PACKAGE = "@loutres/dsh-connectors"

export const REMOTE_JSON_TYPE = `${REMOTE_PACKAGE}/json`

export interface HubEntriesApi {
  watchOverview(cursor?: string, signal?: AbortSignal): AsyncIterable<HubOverview>
  watchPage(subject: PageSubject, cursor?: string, signal?: AbortSignal): AsyncIterable<HubPage>
  addEntry(request: NewEntryRequest): Promise<HubResult>
  removeEntry(entryId: string): Promise<HubResult>
  setInput(entryId: string, input: ConnectorJson): Promise<HubResult>
  editEntry(subject: PageSubject, entryId: string, edit: EntryEdit): Promise<HubResult>
  settingChoices(subject: PageSubject, entryId: string, key: string): Promise<SettingChoicesView>
  retry(target: TargetRef, entryId: string): Promise<HubResult>
  grantConsent(entryId: string, digest: string): Promise<HubResult>
  revokeConsent(entryId: string): Promise<HubResult>
}

export interface HubAccountsApi {
  watch(signal?: AbortSignal): AsyncIterable<ConnectionsSnapshot>
  watchAttempt(attemptId: string, signal?: AbortSignal): AsyncIterable<ConnectionAttemptDetail>
  configureClient(provider: string, change: OAuthClientChange): Promise<ConnectionProviderView>
  forgetClient(provider: string): Promise<ConnectionProviderView>
  authorize(request: ConnectionAuthorizeRequest): Promise<ConnectionAuthorization>
  begin(request: ConnectionBeginRequest): Promise<ConnectionAttemptView>
  submit(
    attemptId: string,
    stepId: string,
    answer: ConnectionStepAnswer,
  ): Promise<ConnectionAttemptView>
  cancel(attemptId: string): Promise<ConnectionAttemptView>
  connectCredential(request: CredentialConnectRequest): Promise<CredentialConnectResult>
  rename(connectionId: string, label: string): Promise<ConnectionView>
  disconnect(connectionId: string): Promise<ConnectionRemoval>
}

export interface HubAsksApi {
  watch(signal?: AbortSignal): AsyncIterable<AsksSnapshot>
}

export interface HubMcpApi {
  watch(entryId: string, signal?: AbortSignal): AsyncIterable<McpEntryWatch>
  discover(entryId: string): Promise<void>
  loadTools(entryId: string, request: McpLoadRequest): Promise<void>
  pinTools(entryId: string, permissions: McpToolPermissions): Promise<void>
  acceptChanges(entryId: string, request: McpLoadRequest): Promise<McpAcceptResult>
}

export interface HubInquiriesApi {
  watch(signal?: AbortSignal): AsyncIterable<InquiriesSnapshot>
  answer(inquiryId: string, choice: string): Promise<InquiryReply>
}

export interface ConnectorHubRemoteApi {
  readonly connectorHubEntries: HubEntriesApi
  readonly connectorHubAccounts: HubAccountsApi
  readonly connectorHubAsks: HubAsksApi
  readonly connectorHubMcp: HubMcpApi
  readonly connectorHubInquiries: HubInquiriesApi
}

export type RemoteNamespace = keyof ConnectorHubRemoteApi

export const REMOTE_NAMESPACES = [
  "connectorHubEntries",
  "connectorHubAccounts",
  "connectorHubAsks",
  "connectorHubMcp",
  "connectorHubInquiries",
] as const satisfies readonly RemoteNamespace[]

export interface RemoteParameter {
  readonly name: string
  readonly optional?: true
}

export interface RemoteMethodContract {
  readonly parameters: readonly RemoteParameter[]
  readonly stream?: true
}

type MethodContracts<Api> = { readonly [Method in keyof Api]: RemoteMethodContract }

type ParameterSpec = string | RemoteParameter

const parameterOf = (spec: ParameterSpec): RemoteParameter =>
  typeof spec === "string" ? { name: spec } : spec

const optional = (name: string): RemoteParameter => ({ name, optional: true })

const watch = (...specs: ParameterSpec[]): RemoteMethodContract => ({
  parameters: specs.map(parameterOf),
  stream: true,
})

const call = (...specs: ParameterSpec[]): RemoteMethodContract => ({
  parameters: specs.map(parameterOf),
})

export const REMOTE_METHODS: {
  readonly [Namespace in RemoteNamespace]: MethodContracts<ConnectorHubRemoteApi[Namespace]>
} = {
  connectorHubEntries: {
    watchOverview: watch(optional("cursor")),
    watchPage: watch("subject", optional("cursor")),
    addEntry: call("request"),
    removeEntry: call("entryId"),
    setInput: call("entryId", "input"),
    editEntry: call("subject", "entryId", "edit"),
    settingChoices: call("subject", "entryId", "key"),
    retry: call("target", "entryId"),
    grantConsent: call("entryId", "digest"),
    revokeConsent: call("entryId"),
  },
  connectorHubAccounts: {
    watch: watch(),
    watchAttempt: watch("attemptId"),
    configureClient: call("provider", "change"),
    forgetClient: call("provider"),
    authorize: call("request"),
    begin: call("request"),
    submit: call("attemptId", "stepId", "answer"),
    cancel: call("attemptId"),
    connectCredential: call("request"),
    rename: call("connectionId", "label"),
    disconnect: call("connectionId"),
  },
  connectorHubAsks: {
    watch: watch(),
  },
  connectorHubMcp: {
    watch: watch("entryId"),
    discover: call("entryId"),
    loadTools: call("entryId", "request"),
    pinTools: call("entryId", "permissions"),
    acceptChanges: call("entryId", "request"),
  },
  connectorHubInquiries: {
    watch: watch(),
    answer: call("inquiryId", "choice"),
  },
}

export interface RemoteEndpoint {
  readonly id: string
  readonly namespace: RemoteNamespace
  readonly method: string
  readonly contract: RemoteMethodContract
}

export const REMOTE_ENDPOINTS: readonly RemoteEndpoint[] = REMOTE_NAMESPACES.flatMap((namespace) =>
  Object.entries<RemoteMethodContract>(REMOTE_METHODS[namespace]).map(([method, contract]) => ({
    id: `${REMOTE_PACKAGE}#${namespace}/${method}`,
    namespace,
    method,
    contract,
  })),
)
