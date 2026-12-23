import type { AnyConnectorDefinition, ConnectionAccounts, Disposer } from "../../contract"
import { connectionName } from "../../shared/accounts"
import type { ConnectionGateway } from "../connection-gateway"
import type { OwnedWriteQueue } from "../queue"
import type { ConnectorTable } from "../repository"
import { createConnectionAccess } from "./access"
import { createConnectionAccountsApi } from "./api"
import { CALLBACK_HEADERS, callbackPage } from "./callback-page"
import { createOAuthClients } from "./clients"
import { createSignInCompletion } from "./complete-signin"
import type { CredentialFetch as AccountCredentialFetch } from "./credential-http"
import { createCredentialRecords, createSecretValueRecords } from "./credential-records"
import { createCredentialSignIn } from "./credential-signin"
import type { ClientRecord, ConnectionRecord, RemovalRecord } from "./domain"
import { type ConnectionForget, createConnectionForget } from "./forget"
import { createConnectionGateway } from "./gateway"
import { createConnectionImports } from "./imports"
import { createManagedSignIns } from "./managed-signin"
import { createManagedStatus } from "./managed-status"
import type { OAuthFetch } from "./oauth"
import { createOAuthSignIn } from "./oauth-signin"
import { type ConnectionOpener, createConnectionOpener } from "./open"
import { type ConnectionProviders, createConnectionProviders } from "./providers"
import { createConnectionRemovals } from "./removals"
import type { CredentialRecords } from "./secret-record"
import { createSecretSignIn } from "./secret-signin"
import { createConnectionServices } from "./services"
import { createConnectionStore } from "./store"
import { createConnectionTokens } from "./tokens"
import { createConnectionVault } from "./vault"

export interface ConnectionAccountsDeps {
  readonly queue: OwnedWriteQueue
  readonly connections: ConnectorTable<ConnectionRecord>
  readonly clients: ConnectorTable<ClientRecord>
  readonly removals: ConnectorTable<RemovalRecord>
  readonly connectors: () => readonly AnyConnectorDefinition[]
  readonly credentials: CredentialRecords
  readonly credentialsReady: () => boolean
  readonly oauthFetch: OAuthFetch
  readonly credentialFetch: AccountCredentialFetch
  readonly now: () => number
  readonly newConnectionId: () => string
  readonly newAttemptId: () => string
  readonly secret: () => string
  readonly challenge: (verifier: string) => string
  readonly later: (ms: number, work: () => void) => Disposer
  readonly deadline: (ms: number) => AbortSignal
  readonly warn: (message: string) => void
}

export interface ConnectionAccountsRuntime {
  readonly providers: ConnectionProviders
  readonly accounts: ConnectionAccounts
  readonly imports: ReturnType<typeof createConnectionImports>
  readonly store: ReturnType<typeof createConnectionStore>
  readonly open: ConnectionOpener
  readonly gateway: ConnectionGateway
  readonly forget: ConnectionForget
  reloadClients(): void
  callback(request: Request): Promise<Response>
  dispose(): Promise<void>
}

export function createConnectionAccounts(deps: ConnectionAccountsDeps): ConnectionAccountsRuntime {
  const store = createConnectionStore({
    queue: deps.queue,
    connections: deps.connections,
    clients: deps.clients,
    pendingRemovals: deps.removals,
    now: deps.now,
  })
  const providers = createConnectionProviders()
  const services = createConnectionServices({ list: deps.connectors }, providers)
  const vault = createConnectionVault(deps.credentials)
  const credentialRecords = createCredentialRecords(deps.credentials)
  const secretRecords = createSecretValueRecords(deps.credentials)
  const clients = createOAuthClients({
    store,
    vault,
    providers,
    warn: deps.warn,
  })
  const imports = createConnectionImports({
    store,
    providers,
    vault,
    credentialRecords,
    secretRecords,
    clients,
    now: deps.now,
  })
  const reloadClients = () => {
    if (!deps.credentialsReady()) return
    for (const provider of providers.list()) {
      if (provider.kind === "oauth") void clients.load(provider.id)
    }
  }
  const stopProviders = providers.subscribe(reloadClients)
  const tokens = createConnectionTokens({
    store,
    vault,
    providers,
    client: (provider) => clients.credentials(provider),
    fetch: deps.oauthFetch,
    now: deps.now,
    deadline: deps.deadline,
  })
  const openAccess = createConnectionAccess({
    providers,
    store,
    tokens,
    credentials: credentialRecords,
    secrets: secretRecords,
    fetch: deps.credentialFetch,
    deadline: deps.deadline,
    warn: deps.warn,
  })
  const open = createConnectionOpener({ store, open: openAccess, deadline: deps.deadline })
  const status = createManagedStatus({ providers, store, warn: deps.warn })
  const stopStatus = status.start()
  const removals = createConnectionRemovals({
    providers,
    store,
    readiness: status,
    deadline: deps.deadline,
    now: deps.now,
    warn: deps.warn,
  })
  const stopRemovals = removals.start()
  const requests = { providers, services, store }
  const complete = createSignInCompletion({
    store,
    newConnectionId: deps.newConnectionId,
    now: deps.now,
  })
  const oauth = createOAuthSignIn({
    ...requests,
    complete,
    vault,
    tokens,
    clients,
    client: (provider) => clients.credentials(provider),
    fetch: deps.oauthFetch,
    secret: deps.secret,
    challenge: deps.challenge,
    newAttemptId: deps.newAttemptId,
    now: deps.now,
    later: deps.later,
    deadline: deps.deadline,
  })
  const managed = createManagedSignIns({
    ...requests,
    complete,
    newAttemptId: deps.newAttemptId,
    now: deps.now,
    later: deps.later,
    deadline: deps.deadline,
    warn: deps.warn,
  })
  const credential = createCredentialSignIn({
    ...requests,
    complete,
    records: credentialRecords,
    fetch: deps.credentialFetch,
    deadline: deps.deadline,
    warn: deps.warn,
  })
  const secret = createSecretSignIn({ ...requests, complete, records: secretRecords })
  const accounts = createConnectionAccountsApi({
    providers,
    services,
    store,
    clients,
    oauth,
    managed,
    providerReadiness: status,
    removals,
    credential,
    secret,
    credentialRecords,
    secretRecords,
    vault,
    tokens,
    fetch: deps.oauthFetch,
    deadline: deps.deadline,
  })
  const gateway = createConnectionGateway({ store, open })
  const forget = createConnectionForget({
    store,
    credentialRecords,
    secretRecords,
    tokens,
    vault,
  })
  const callback = async (request: Request): Promise<Response> => {
    if (request.method !== "GET") {
      return new Response(null, { status: 204, headers: CALLBACK_HEADERS })
    }
    const outcome = await oauth.callback(new URL(request.url).searchParams)
    const page = outcome.ok
      ? callbackPage(
          `${outcome.provider} account connected`,
          `${connectionName(outcome.connection)} is connected to DeepSeek Harness. You can close this tab.`,
        )
      : callbackPage("Sign-in failed", outcome.reason)
    return new Response(page, {
      status: outcome.ok ? 200 : outcome.status,
      headers: CALLBACK_HEADERS,
    })
  }
  return {
    providers,
    accounts,
    imports,
    store,
    open,
    gateway,
    forget,
    reloadClients,
    callback,
    async dispose() {
      stopProviders()
      stopRemovals()
      stopStatus()
      managed.dispose()
      oauth.dispose()
      await deps.queue.idle()
    },
  }
}
