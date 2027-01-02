import type {
  ConnectionAttemptDetail,
  ConnectionAttemptView,
  ConnectionAuthorization,
  ConnectionBeginRequest,
  ConnectionProviderView,
  ConnectionRemoval,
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
} from "../shared/hub-views"
import type {
  McpAcceptResult,
  McpEntryWatch,
  McpLoadRequest,
  McpToolPermissions,
} from "../shared/mcp-views"
import type { RemoteResult, StreamHandle } from "./dsh"
import { followStream } from "./follow"
import { createStore, type Observable, type Store } from "./observable"
import { type HubRemote, settledValue } from "./remote"

export type Loaded<T> =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: T }
  | { readonly status: "failed"; readonly message: string }

export interface AuthorizeRequest {
  readonly provider: string
  readonly services: readonly string[]
  readonly label?: string
  readonly connectionId?: string
}

export interface AccountActions {
  configureClient(provider: string, change: OAuthClientChange): Promise<ConnectionProviderView>
  forgetClient(provider: string): Promise<ConnectionProviderView>
  authorize(request: AuthorizeRequest): Promise<ConnectionAuthorization>
  begin(request: ConnectionBeginRequest): Promise<ConnectionAttemptView>
  submit(
    attemptId: string,
    stepId: string,
    values: Readonly<Record<string, string>>,
  ): Promise<ConnectionAttemptView>
  cancel(attemptId: string): Promise<ConnectionAttemptView>
  connectCredential(request: CredentialConnectRequest): Promise<CredentialConnectResult>
  rename(connectionId: string, label: string): Promise<ConnectionView>
  disconnect(connectionId: string): Promise<ConnectionRemoval>
}

export interface EntryActions {
  addEntry(request: NewEntryRequest): Promise<HubResult>
  removeEntry(entryId: string): Promise<HubResult>
  setInput(entryId: string, input: ConnectorJson): Promise<HubResult>
  editEntry(subject: PageSubject, entryId: string, edit: EntryEdit): Promise<HubResult>
  settingChoices(subject: PageSubject, entryId: string, key: string): Promise<SettingChoicesView>
  retry(target: TargetRef, entryId: string): Promise<HubResult>
  grantConsent(entryId: string, digest: string): Promise<HubResult>
  revokeConsent(entryId: string): Promise<HubResult>
}

export interface McpActions {
  discover(entryId: string): Promise<void>
  loadTools(entryId: string, request: McpLoadRequest): Promise<void>
  pinTools(entryId: string, permissions: McpToolPermissions): Promise<void>
  acceptChanges(entryId: string, request: McpLoadRequest): Promise<McpAcceptResult>
}

export interface InquiryActions {
  answer(inquiryId: string, choice: string): Promise<InquiryReply>
}

export interface HubClient {
  readonly overview: Observable<Loaded<HubOverview>>
  page(subject: PageSubject): Observable<Loaded<HubPage>>
  readonly accounts: Observable<Loaded<ConnectionsSnapshot>>
  attempt(attemptId: string): Observable<Loaded<ConnectionAttemptDetail>>
  readonly asks: Observable<Loaded<AsksSnapshot>>
  readonly entries: EntryActions
  readonly accountActions: AccountActions
  mcp(entryId: string): Observable<Loaded<McpEntryWatch>>
  readonly mcpActions: McpActions
  readonly inquiries: Observable<Loaded<InquiriesSnapshot>>
  readonly inquiryActions: InquiryActions
}

export interface HubClientDeps {
  readonly remote: Promise<HubRemote>
  readonly generation: Observable<object | undefined>
  readonly origin: () => string
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function lazyFeed<T>(start: (store: Store<Loaded<T>>) => () => void): Observable<Loaded<T>> {
  const store = createStore<Loaded<T>>({ status: "loading" })
  let users = 0
  let stop: (() => void) | undefined
  return {
    getSnapshot: store.getSnapshot,
    subscribe(listener) {
      const off = store.subscribe(listener)
      users++
      if (users === 1) stop = start(store)
      let left = false
      return () => {
        if (left) return
        left = true
        off()
        users--
        if (users === 0) {
          stop?.()
          stop = undefined
        }
      }
    },
  }
}

export function createHubClient(deps: HubClientDeps): HubClient {
  const follow =
    <T>(open: (remote: HubRemote, current: T | undefined) => StreamHandle<T>) =>
    (store: Store<Loaded<T>>) => {
      let stopped = false
      let stop: (() => void) | undefined
      void deps.remote.then(
        (remote) => {
          if (stopped) return
          stop = followStream<T>({
            generation: deps.generation,
            open: () => {
              const current = store.getSnapshot()
              return open(remote, current.status === "ready" ? current.value : undefined)
            },
            item: (value) => store.set({ status: "ready", value }),
            lost: (message) => {
              if (message !== undefined) store.set({ status: "failed", message })
            },
          })
        },
        (error: unknown) => store.set({ status: "failed", message: messageOf(error) }),
      )
      return () => {
        stopped = true
        stop?.()
      }
    }
  const keyed = <K, T>(keyOf: (key: K) => string, make: (key: K) => Observable<T>) => {
    const cache = new Map<string, Observable<T>>()
    return (key: K) => {
      const name = keyOf(key)
      const known = cache.get(name)
      if (known !== undefined) return known
      const made = make(key)
      cache.set(name, made)
      return made
    }
  }
  const call = async <T>(run: (remote: HubRemote) => Promise<RemoteResult<T>>): Promise<T> =>
    settledValue(run(await deps.remote))
  const entries = (remote: HubRemote) => remote.connectorHubEntries
  const accounts = (remote: HubRemote) => remote.connectorHubAccounts
  const mcp = (remote: HubRemote) => remote.connectorHubMcp
  return {
    overview: lazyFeed(
      follow((remote, current) => entries(remote).watchOverview(current?.version)),
    ),
    page: keyed(
      (subject: PageSubject) => JSON.stringify(subject),
      (subject) =>
        lazyFeed(follow((remote, current) => entries(remote).watchPage(subject, current?.version))),
    ),
    accounts: lazyFeed(follow((remote) => accounts(remote).watch())),
    attempt: keyed(
      (attemptId: string) => attemptId,
      (attemptId) => lazyFeed(follow((remote) => accounts(remote).watchAttempt(attemptId))),
    ),
    asks: lazyFeed(follow((remote) => remote.connectorHubAsks.watch())),
    entries: {
      addEntry: (request) => call((remote) => entries(remote).addEntry(request)),
      removeEntry: (entryId) => call((remote) => entries(remote).removeEntry(entryId)),
      setInput: (entryId, input) => call((remote) => entries(remote).setInput(entryId, input)),
      editEntry: (subject, entryId, edit) =>
        call((remote) => entries(remote).editEntry(subject, entryId, edit)),
      settingChoices: (subject, entryId, key) =>
        call((remote) => entries(remote).settingChoices(subject, entryId, key)),
      retry: (target, entryId) => call((remote) => entries(remote).retry(target, entryId)),
      grantConsent: (entryId, digest) =>
        call((remote) => entries(remote).grantConsent(entryId, digest)),
      revokeConsent: (entryId) => call((remote) => entries(remote).revokeConsent(entryId)),
    },
    accountActions: {
      configureClient: (provider, change) =>
        call((remote) => accounts(remote).configureClient(provider, change)),
      forgetClient: (provider) => call((remote) => accounts(remote).forgetClient(provider)),
      authorize: (request) =>
        call((remote) =>
          accounts(remote).authorize({
            provider: request.provider,
            services: request.services,
            ...(request.label === undefined ? {} : { label: request.label }),
            ...(request.connectionId === undefined ? {} : { connectionId: request.connectionId }),
            origin: deps.origin(),
          }),
        ),
      begin: (request) => call((remote) => accounts(remote).begin(request)),
      submit: (attemptId, stepId, values) =>
        call((remote) => accounts(remote).submit(attemptId, stepId, { values })),
      cancel: (attemptId) => call((remote) => accounts(remote).cancel(attemptId)),
      connectCredential: (request) => call((remote) => accounts(remote).connectCredential(request)),
      rename: (connectionId, label) =>
        call((remote) => accounts(remote).rename(connectionId, label)),
      disconnect: (connectionId) => call((remote) => accounts(remote).disconnect(connectionId)),
    },
    mcp: keyed(
      (entryId: string) => entryId,
      (entryId) => lazyFeed(follow((remote) => mcp(remote).watch(entryId))),
    ),
    mcpActions: {
      discover: (entryId) => call((remote) => mcp(remote).discover(entryId)),
      loadTools: (entryId, request) => call((remote) => mcp(remote).loadTools(entryId, request)),
      pinTools: (entryId, permissions) =>
        call((remote) => mcp(remote).pinTools(entryId, permissions)),
      acceptChanges: (entryId, request) =>
        call((remote) => mcp(remote).acceptChanges(entryId, request)),
    },
    inquiries: lazyFeed(follow((remote) => remote.connectorHubInquiries.watch())),
    inquiryActions: {
      answer: (inquiryId, choice) =>
        call((remote) => remote.connectorHubInquiries.answer(inquiryId, choice)),
    },
  }
}
