import type { Context } from "@deepseek-ai/cordis"
import { Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol"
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
import type { AccountsHandlers } from "../host/remote/accounts"
import type { AsksHandlers } from "../host/remote/asks"
import type { RemoteCaller } from "../host/remote/caller"
import type { EntriesHandlers } from "../host/remote/entries"
import { watchStream } from "../host/remote/stream"
import type {
  AsksSnapshot,
  EntryEdit,
  HubOverview,
  HubPage,
  HubResult,
  NewEntryRequest,
  PageSubject,
} from "../shared/hub-views"
import type {
  HubAccountsApi,
  HubAsksApi,
  HubEntriesApi,
  RemoteNamespace,
} from "../shared/remote-contract"

const callerOf = (ctx: Context): RemoteCaller | undefined => ctx.invocation?.peer.principal

const ENTRIES = Symbol("connectorHubEntries")

export const ENTRIES_REMOTE = "connectorHubEntries" satisfies RemoteNamespace

export class HubEntriesRemoteService extends TypertRemoteService implements HubEntriesApi {
  [ENTRIES]: EntriesHandlers

  constructor(ctx: Context, handlers: EntriesHandlers) {
    super(ctx, ENTRIES_REMOTE)
    this[ENTRIES] = handlers
  }

  @Remote({ mode: "stream" })
  async *watchOverview(signal?: AbortSignal): AsyncIterable<HubOverview> {
    const handlers = this[ENTRIES]
    yield* watchStream(handlers.overview(callerOf(this.ctx)), handlers.subscribe, signal)
  }

  @Remote({ mode: "stream" })
  async *watchPage(subject: PageSubject, signal?: AbortSignal): AsyncIterable<HubPage> {
    const handlers = this[ENTRIES]
    yield* watchStream(handlers.page(callerOf(this.ctx), subject), handlers.subscribe, signal)
  }

  @Remote
  addEntry(request: NewEntryRequest): Promise<HubResult> {
    return this[ENTRIES].addEntry(callerOf(this.ctx), request)
  }

  @Remote
  removeEntry(entryId: string): Promise<HubResult> {
    return this[ENTRIES].removeEntry(callerOf(this.ctx), entryId)
  }

  @Remote
  setInput(entryId: string, input: ConnectorJson): Promise<HubResult> {
    return this[ENTRIES].setInput(callerOf(this.ctx), entryId, input)
  }

  @Remote
  editEntry(subject: PageSubject, entryId: string, edit: EntryEdit): Promise<HubResult> {
    return this[ENTRIES].editEntry(callerOf(this.ctx), subject, entryId, edit)
  }

  @Remote
  retry(target: TargetRef, entryId: string): Promise<HubResult> {
    return this[ENTRIES].retry(callerOf(this.ctx), target, entryId)
  }

  @Remote
  grantConsent(entryId: string, digest: string): Promise<HubResult> {
    return this[ENTRIES].grantConsent(callerOf(this.ctx), entryId, digest)
  }

  @Remote
  revokeConsent(entryId: string): Promise<HubResult> {
    return this[ENTRIES].revokeConsent(callerOf(this.ctx), entryId)
  }
}

const ACCOUNTS = Symbol("connectorHubAccounts")

export const ACCOUNTS_REMOTE = "connectorHubAccounts" satisfies RemoteNamespace

export class HubAccountsRemoteService extends TypertRemoteService implements HubAccountsApi {
  [ACCOUNTS]: AccountsHandlers

  constructor(ctx: Context, handlers: AccountsHandlers) {
    super(ctx, ACCOUNTS_REMOTE)
    this[ACCOUNTS] = handlers
  }

  @Remote({ mode: "stream" })
  async *watch(signal?: AbortSignal): AsyncIterable<ConnectionsSnapshot> {
    const handlers = this[ACCOUNTS]
    yield* watchStream(handlers.snapshot(callerOf(this.ctx)), handlers.subscribe, signal)
  }

  @Remote({ mode: "stream" })
  async *watchAttempt(
    attemptId: string,
    signal?: AbortSignal,
  ): AsyncIterable<ConnectionAttemptDetail> {
    const handlers = this[ACCOUNTS]
    yield* watchStream(handlers.attempt(callerOf(this.ctx), attemptId), handlers.subscribe, signal)
  }

  @Remote
  configureClient(provider: string, change: OAuthClientChange): Promise<ConnectionProviderView> {
    return this[ACCOUNTS].configureClient(callerOf(this.ctx), provider, change)
  }

  @Remote
  authorize(request: ConnectionAuthorizeRequest): Promise<ConnectionAuthorization> {
    return this[ACCOUNTS].authorize(callerOf(this.ctx), request)
  }

  @Remote
  begin(request: ConnectionBeginRequest): Promise<ConnectionAttemptView> {
    return this[ACCOUNTS].begin(callerOf(this.ctx), request)
  }

  @Remote
  submit(
    attemptId: string,
    stepId: string,
    answer: ConnectionStepAnswer,
  ): Promise<ConnectionAttemptView> {
    return this[ACCOUNTS].submit(callerOf(this.ctx), attemptId, stepId, answer)
  }

  @Remote
  cancel(attemptId: string): Promise<ConnectionAttemptView> {
    return this[ACCOUNTS].cancel(callerOf(this.ctx), attemptId)
  }

  @Remote
  connectCredential(request: CredentialConnectRequest): Promise<CredentialConnectResult> {
    return this[ACCOUNTS].connectCredential(callerOf(this.ctx), request)
  }

  @Remote
  rename(connectionId: string, label: string): Promise<ConnectionView> {
    return this[ACCOUNTS].rename(callerOf(this.ctx), connectionId, label)
  }

  @Remote
  disconnect(connectionId: string): Promise<ConnectionRemoval> {
    return this[ACCOUNTS].disconnect(callerOf(this.ctx), connectionId)
  }
}

const ASKS = Symbol("connectorHubAsks")

export const ASKS_REMOTE = "connectorHubAsks" satisfies RemoteNamespace

export class HubAsksRemoteService extends TypertRemoteService implements HubAsksApi {
  [ASKS]: AsksHandlers

  constructor(ctx: Context, handlers: AsksHandlers) {
    super(ctx, ASKS_REMOTE)
    this[ASKS] = handlers
  }

  @Remote({ mode: "stream" })
  async *watch(signal?: AbortSignal): AsyncIterable<AsksSnapshot> {
    const handlers = this[ASKS]
    yield* watchStream(handlers.snapshot(callerOf(this.ctx)), handlers.subscribe, signal)
  }
}
