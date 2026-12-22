import {
  CONNECTION_CALLBACK_PATH,
  type ConnectionAccounts,
  type ConnectionAttemptDetail,
  type ConnectionAuthorizeRequest,
  type ConnectionBeginRequest,
  type ConnectionMethodView,
  type ConnectionProviderView,
  type ConnectionRemoval,
  type ConnectionsSnapshot,
  type ConnectionView,
  type CredentialConnectRequest,
  type CredentialConnectResult,
  type CredentialField,
  type CredentialServerRule,
  type OAuthClientChange,
} from "../../contract/connections"
import type { ConnectorText } from "../../contract/json"
import type { ConnectionProvider } from "../../contract/providers"
import { connectionLabelProblem } from "../../shared/accounts"
import type { OAuthClients } from "./clients"
import type { CredentialSecretRecords, SecretValueRecords } from "./credential-records"
import type { CredentialSignIn } from "./credential-signin"
import type { ConnectionRecord } from "./domain"
import type { ManagedSignIns } from "./managed-signin"
import type { ManagedStatus } from "./managed-status"
import { type OAuthFetch, revokeToken } from "./oauth"
import type { OAuthSignIn } from "./oauth-signin"
import type { ConnectionProviders } from "./providers"
import type { ConnectionRemovals } from "./removals"
import type { SecretSignIn } from "./secret-signin"
import type { ConnectionServices } from "./services"
import { type ConnectionStore, connectionInfo } from "./store"
import { messageOf } from "./texts"
import type { ConnectionTokens } from "./tokens"
import type { ConnectionVault } from "./vault"

export interface ConnectionAccountsApiDeps {
  providers: Pick<ConnectionProviders, "get" | "list" | "subscribe">
  services: ConnectionServices
  store: ConnectionStore
  clients: Pick<OAuthClients, "view" | "configure" | "subscribe">
  oauth: Pick<OAuthSignIn, "start" | "attempts" | "subscribe">
  managed: Pick<
    ManagedSignIns,
    "begin" | "submit" | "cancel" | "cancelFor" | "detail" | "attempts" | "subscribe"
  >
  providerReadiness: Pick<ManagedStatus, "subscribeReadiness">
  removals: Pick<ConnectionRemovals, "remove" | "views">
  credential: CredentialSignIn
  secret: SecretSignIn
  credentialRecords: Pick<CredentialSecretRecords, "remove">
  secretRecords: Pick<SecretValueRecords, "remove">
  vault: Pick<ConnectionVault, "grant" | "removeGrant">
  tokens: Pick<ConnectionTokens, "forget">
  fetch: OAuthFetch
  deadline(ms: number): AbortSignal
}

const REVOKE_TIMEOUT_MS = 15_000

const textCopy = (text: ConnectorText): ConnectorText =>
  text.ja === undefined ? { en: text.en } : { en: text.en, ja: text.ja }

function credentialServerRuleOf(rule: CredentialServerRule): CredentialServerRule {
  switch (rule.kind) {
    case "asked":
      return {
        kind: "asked",
        label: textCopy(rule.label),
        ...(rule.help === undefined ? {} : { help: textCopy(rule.help) }),
        example: rule.example,
      }
    case "fixed":
      return { kind: "fixed", url: rule.url }
  }
}

function credentialFieldOf(field: CredentialField): CredentialField {
  const shared = {
    key: field.key,
    label: textCopy(field.label),
    ...(field.help === undefined ? {} : { help: textCopy(field.help) }),
    ...(field.pattern === undefined ? {} : { pattern: field.pattern }),
    maxLength: field.maxLength,
  }
  switch (field.kind) {
    case "secret":
      return { ...shared, kind: "secret" }
    case "text":
      return { ...shared, kind: "text", required: field.required }
  }
}

type Removal = { readonly revoked: true } | { readonly revoked: false; readonly reason: string }

export function createConnectionAccountsApi(deps: ConnectionAccountsApiDeps): ConnectionAccounts {
  const viewOf = (record: ConnectionRecord): ConnectionView => {
    const info = connectionInfo(record)
    const { authority } = record
    switch (authority.kind) {
      case "oauth":
        return { ...info, method: "oauth", grantedScopes: authority.grantedScopes }
      case "managed":
        return { ...info, method: "managed" }
      case "credential":
        return {
          ...info,
          method: "credential",
          server: authority.server,
          parameters: { ...authority.parameters },
        }
      case "secret":
        return { ...info, method: "secret" }
    }
  }
  const methodOf = (provider: ConnectionProvider): ConnectionMethodView => {
    switch (provider.kind) {
      case "oauth":
        return {
          kind: "oauth",
          client: deps.clients.view(provider.id),
          callbackPath: CONNECTION_CALLBACK_PATH,
        }
      case "managed":
        return { kind: "managed", readiness: provider.readiness.read() }
      case "credential":
        return {
          kind: "credential",
          server: credentialServerRuleOf(provider.server),
          fields: provider.fields.map(credentialFieldOf),
        }
      case "secret":
        return { kind: "secret", fields: provider.fields.map(credentialFieldOf) }
    }
  }
  const providerName = (record: ConnectionRecord) =>
    deps.providers.get(record.provider)?.name ?? `the provider "${record.provider}"`
  const requireProvider = (id: string) => {
    const provider = deps.providers.get(id)
    if (provider === undefined) throw new Error(`the provider "${id}" is not registered`)
    return provider
  }
  const providerView = (id: string): ConnectionProviderView => {
    const provider = requireProvider(id)
    return {
      id,
      name: provider.name,
      services: deps.services.of(id),
      method: methodOf(provider),
      ...(provider.identity === undefined ? {} : { identity: provider.identity }),
      development: provider.development === true,
      ...(provider.guide === undefined ? {} : { guide: provider.guide }),
    }
  }
  const require = (connectionId: unknown) => {
    const record = typeof connectionId === "string" ? deps.store.get(connectionId) : undefined
    if (record === undefined) throw new Error("no such connection")
    return record
  }
  const revoke = async (record: ConnectionRecord): Promise<Removal> => {
    const provider = deps.providers.get(record.provider)
    const endpoint = provider?.kind === "oauth" ? provider.oauth.revocationEndpoint : undefined
    if (endpoint === undefined) {
      return {
        revoked: false,
        reason: "the provider offers no revocation; remove the access in the account's settings",
      }
    }
    try {
      const grant = await deps.vault.grant(record.id)
      await revokeToken(deps.fetch, endpoint, grant.refreshToken, deps.deadline(REVOKE_TIMEOUT_MS))
      return { revoked: true }
    } catch (error) {
      return {
        revoked: false,
        reason: `the provider did not confirm the revocation (${messageOf(error)}); remove the access in the account's settings`,
      }
    }
  }
  const providerViews = () => deps.providers.list().map((provider) => providerView(provider.id))
  const connectionViews = () => deps.store.list().map(viewOf)
  return {
    snapshot(): ConnectionsSnapshot {
      return {
        providers: providerViews(),
        connections: connectionViews(),
        attempts: [...deps.oauth.attempts(), ...deps.managed.attempts()].sort(
          (a, b) => b.startedAt - a.startedAt,
        ),
        removals: deps.removals.views(),
      }
    },
    providers: providerViews,
    connections: connectionViews,
    async configureClient(provider: string, change: OAuthClientChange) {
      const found = requireProvider(provider)
      if (found.kind !== "oauth") throw new Error(`${found.name} does not sign in with OAuth`)
      await deps.clients.configure(provider, change)
      return providerView(provider)
    },
    authorize: (request: ConnectionAuthorizeRequest) => deps.oauth.start(request),
    begin: (request: ConnectionBeginRequest) => deps.managed.begin(request),
    submit: (attemptId, stepId, answer) => deps.managed.submit(attemptId, stepId, answer),
    cancel: (attemptId) => deps.managed.cancel(attemptId),
    attempt: (attemptId: string): ConnectionAttemptDetail => deps.managed.detail(attemptId),
    async connectCredential(request: CredentialConnectRequest): Promise<CredentialConnectResult> {
      const wanted =
        typeof request === "object" && request !== null
          ? (request as { readonly provider?: unknown }).provider
          : undefined
      const provider = typeof wanted === "string" ? deps.providers.get(wanted) : undefined
      const outcome =
        provider?.kind === "secret"
          ? await deps.secret.connect(request)
          : await deps.credential.connect(request)
      switch (outcome.connected) {
        case true:
          return { connected: true, view: viewOf(outcome.record) }
        case false:
          return outcome
      }
    },
    async rename(connectionId: string, label: string) {
      require(connectionId)
      if (typeof label !== "string") throw new Error("the label must be text")
      const problem = connectionLabelProblem(label)
      if (problem !== undefined) throw new Error(problem)
      return viewOf(await deps.store.rename(connectionId, label.trim()))
    },
    async disconnect(connectionId: string): Promise<ConnectionRemoval> {
      const record = require(connectionId)
      const { authority } = record
      const detach = async () => {
        await deps.store.remove(record.id)
      }
      switch (authority.kind) {
        case "managed":
          deps.managed.cancelFor(record.id)
          return { connectionId: record.id, ...(await deps.removals.remove(record, detach)) }
        case "oauth": {
          const removal = await revoke(record)
          deps.tokens.forget(record.id)
          await deps.vault.removeGrant(record.id)
          await detach()
          return { connectionId: record.id, ...removal }
        }
        case "credential": {
          await deps.credentialRecords.remove(record.id)
          await detach()
          const name = providerName(record)
          return {
            connectionId: record.id,
            revoked: false,
            reason: `the key is still at ${name}; remove it in the settings of ${name}`,
          }
        }
        case "secret": {
          await deps.secretRecords.remove(record.id)
          await detach()
          return { connectionId: record.id, revoked: true }
        }
      }
    },
    subscribe(listener) {
      const offs = [
        deps.providers.subscribe(listener),
        deps.store.subscribe(listener),
        deps.clients.subscribe(listener),
        deps.oauth.subscribe(listener),
        deps.managed.subscribe(listener),
        deps.providerReadiness.subscribeReadiness(() => listener()),
      ]
      return () => {
        for (const off of offs) off()
      }
    },
  }
}
