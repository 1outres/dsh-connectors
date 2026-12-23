import type {
  ConnectionAccounts,
  ConnectionAttemptDetail,
  ConnectionAttemptView,
  ConnectionAuthorization,
  ConnectionProviderView,
  ConnectionRemoval,
  ConnectionsSnapshot,
  ConnectionView,
  CredentialConnectResult,
  Disposer,
} from "../../contract"
import { type RemoteCaller, requireOwner } from "./caller"
import {
  authorizeRequest,
  beginRequest,
  clientChange,
  connectionLabel,
  credentialRequest,
  entryId,
  parsed,
  stepAnswer,
} from "./schemas"

export interface AccountsHandlers {
  snapshot(caller: RemoteCaller | undefined): () => ConnectionsSnapshot
  attempt(caller: RemoteCaller | undefined, attemptId: unknown): () => ConnectionAttemptDetail
  subscribe(listener: () => void): Disposer
  configureClient(
    caller: RemoteCaller | undefined,
    provider: unknown,
    change: unknown,
  ): Promise<ConnectionProviderView>
  forgetClient(caller: RemoteCaller | undefined, provider: unknown): Promise<ConnectionProviderView>
  authorize(caller: RemoteCaller | undefined, request: unknown): Promise<ConnectionAuthorization>
  begin(caller: RemoteCaller | undefined, request: unknown): Promise<ConnectionAttemptView>
  submit(
    caller: RemoteCaller | undefined,
    attemptId: unknown,
    stepId: unknown,
    answer: unknown,
  ): Promise<ConnectionAttemptView>
  cancel(caller: RemoteCaller | undefined, attemptId: unknown): Promise<ConnectionAttemptView>
  connectCredential(
    caller: RemoteCaller | undefined,
    request: unknown,
  ): Promise<CredentialConnectResult>
  rename(
    caller: RemoteCaller | undefined,
    connectionId: unknown,
    label: unknown,
  ): Promise<ConnectionView>
  disconnect(caller: RemoteCaller | undefined, connectionId: unknown): Promise<ConnectionRemoval>
}

const MANAGES = "manages connector accounts"

export function createAccountsHandlers(accounts: ConnectionAccounts): AccountsHandlers {
  const owner = (caller: RemoteCaller | undefined) => requireOwner(caller, MANAGES)
  const idOf = (value: unknown, what: string) => parsed(entryId, value, what)
  return {
    snapshot(caller) {
      owner(caller)
      return () => accounts.snapshot()
    },
    attempt(caller, rawAttempt) {
      owner(caller)
      const attemptId = idOf(rawAttempt, "the sign-in")
      accounts.attempt(attemptId)
      return () => accounts.attempt(attemptId)
    },
    subscribe: (listener) => accounts.subscribe(listener),
    configureClient(caller, provider, change) {
      owner(caller)
      return accounts.configureClient(
        idOf(provider, "the provider"),
        parsed(clientChange, change, "the OAuth client"),
      )
    },
    forgetClient(caller, provider) {
      owner(caller)
      return accounts.forgetClient(idOf(provider, "the provider"))
    },
    authorize(caller, request) {
      owner(caller)
      return accounts.authorize(parsed(authorizeRequest, request, "the sign-in"))
    },
    begin(caller, request) {
      owner(caller)
      return accounts.begin(parsed(beginRequest, request, "the sign-in"))
    },
    submit(caller, attemptId, stepId, answer) {
      owner(caller)
      return accounts.submit(
        idOf(attemptId, "the sign-in"),
        idOf(stepId, "the sign-in step"),
        parsed(stepAnswer, answer, "the answer"),
      )
    },
    cancel(caller, attemptId) {
      owner(caller)
      return accounts.cancel(idOf(attemptId, "the sign-in"))
    },
    connectCredential(caller, request) {
      owner(caller)
      return accounts.connectCredential(parsed(credentialRequest, request, "the key"))
    },
    rename(caller, connectionId, label) {
      owner(caller)
      return accounts.rename(
        idOf(connectionId, "the account"),
        parsed(connectionLabel, label, "the name"),
      )
    },
    disconnect(caller, connectionId) {
      owner(caller)
      return accounts.disconnect(idOf(connectionId, "the account"))
    },
  }
}
