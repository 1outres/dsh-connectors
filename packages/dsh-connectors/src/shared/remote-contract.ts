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
  NewEntryRequest,
  PageSubject,
} from "./hub-views"

export const REMOTE_PACKAGE = "@loutres/dsh-connectors"

export const REMOTE_JSON_TYPE = `${REMOTE_PACKAGE}/json`

export interface HubEntriesApi {
  watchOverview(signal?: AbortSignal): AsyncIterable<HubOverview>
  watchPage(subject: PageSubject, signal?: AbortSignal): AsyncIterable<HubPage>
  addEntry(request: NewEntryRequest): Promise<HubResult>
  removeEntry(entryId: string): Promise<HubResult>
  setInput(entryId: string, input: ConnectorJson): Promise<HubResult>
  editEntry(subject: PageSubject, entryId: string, edit: EntryEdit): Promise<HubResult>
  retry(target: TargetRef, entryId: string): Promise<HubResult>
  grantConsent(entryId: string, digest: string): Promise<HubResult>
  revokeConsent(entryId: string): Promise<HubResult>
}

export interface HubAccountsApi {
  watch(signal?: AbortSignal): AsyncIterable<ConnectionsSnapshot>
  watchAttempt(attemptId: string, signal?: AbortSignal): AsyncIterable<ConnectionAttemptDetail>
  configureClient(provider: string, change: OAuthClientChange): Promise<ConnectionProviderView>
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

export interface ConnectorHubRemoteApi {
  readonly connectorHubEntries: HubEntriesApi
  readonly connectorHubAccounts: HubAccountsApi
  readonly connectorHubAsks: HubAsksApi
}

export type RemoteNamespace = keyof ConnectorHubRemoteApi

export const REMOTE_NAMESPACES = [
  "connectorHubEntries",
  "connectorHubAccounts",
  "connectorHubAsks",
] as const satisfies readonly RemoteNamespace[]

export interface RemoteParameter {
  readonly name: string
}

export interface RemoteMethodContract {
  readonly parameters: readonly RemoteParameter[]
  readonly stream?: true
}

type MethodContracts<Api> = { readonly [Method in keyof Api]: RemoteMethodContract }

const watch = (...names: string[]): RemoteMethodContract => ({
  parameters: names.map((name) => ({ name })),
  stream: true,
})

const call = (...names: string[]): RemoteMethodContract => ({
  parameters: names.map((name) => ({ name })),
})

export const REMOTE_METHODS: {
  readonly [Namespace in RemoteNamespace]: MethodContracts<ConnectorHubRemoteApi[Namespace]>
} = {
  connectorHubEntries: {
    watchOverview: watch(),
    watchPage: watch("subject"),
    addEntry: call("request"),
    removeEntry: call("entryId"),
    setInput: call("entryId", "input"),
    editEntry: call("subject", "entryId", "edit"),
    retry: call("target", "entryId"),
    grantConsent: call("entryId", "digest"),
    revokeConsent: call("entryId"),
  },
  connectorHubAccounts: {
    watch: watch(),
    watchAttempt: watch("attemptId"),
    configureClient: call("provider", "change"),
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
