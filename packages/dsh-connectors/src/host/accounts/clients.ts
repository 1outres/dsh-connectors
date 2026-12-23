import type {
  OAuthClientAuthMethod,
  OAuthClientKind,
  OAuthClientView,
} from "../../contract/connections"
import { oauthClientRegistrationOf, parseOAuthClientChange } from "../../shared/accounts"
import type { ClientRecord } from "./domain"
import type { ClientCredentials } from "./oauth"
import type { ConnectionProviders } from "./providers"
import type { ClientEntry, ConnectionStore } from "./store"
import { clientForgottenText, clientReplacedText, messageOf } from "./texts"
import type { ConnectionVault } from "./vault"

export interface OAuthClientsDeps {
  store: Pick<ConnectionStore, "client" | "setClient" | "list" | "setStatus" | "importClient">
  vault: Pick<ConnectionVault, "clientSecret" | "writeClientSecret">
  providers: Pick<ConnectionProviders, "get">
  warn(message: string): void
}

export interface OAuthClients {
  credentials(provider: string): Promise<ClientCredentials | undefined>
  view(provider: string): OAuthClientView
  load(provider: string): Promise<void>
  configure(provider: string, change: unknown): Promise<void>
  register(provider: string, redirectUri: string, signal: AbortSignal): Promise<OAuthClientView>
  importClient(record: ClientRecord, secret: string | undefined): Promise<boolean>
  forget(provider: string): Promise<void>
  subscribe(listener: () => void): () => void
}

const DEFAULT_METHOD: OAuthClientAuthMethod = "client_secret_post"

export function createOAuthClients(deps: OAuthClientsDeps): OAuthClients {
  const secretSet = new Map<string, boolean>()
  const listeners = new Set<() => void>()
  const changed = () => {
    for (const listener of [...listeners]) listener()
  }
  const kindOf = (provider: string): OAuthClientKind => {
    const entry = deps.providers.get(provider)
    return entry === undefined || entry.kind !== "oauth"
      ? "configured"
      : (entry.client?.kind ?? "configured")
  }
  const viewOf = (provider: string): OAuthClientView => {
    const record = deps.store.client(provider)
    const secret = secretSet.get(provider) === true
    const kind = kindOf(provider)
    const method = record?.authMethod ?? DEFAULT_METHOD
    return {
      kind,
      ...(record === undefined ? {} : { clientId: record.clientId }),
      secretSet: secret,
      configured: record !== undefined && (method === "none" || secret),
    }
  }
  return {
    async credentials(provider) {
      const record = deps.store.client(provider)
      if (record === undefined) return undefined
      const tokenEndpointAuthMethod = record.authMethod ?? DEFAULT_METHOD
      if (tokenEndpointAuthMethod === "none") {
        return { clientId: record.clientId, tokenEndpointAuthMethod }
      }
      const clientSecret = await deps.vault.clientSecret(provider)
      return clientSecret === undefined
        ? undefined
        : { clientId: record.clientId, clientSecret, tokenEndpointAuthMethod }
    },
    view: viewOf,
    async load(provider) {
      try {
        secretSet.set(provider, (await deps.vault.clientSecret(provider)) !== undefined)
      } catch (error) {
        secretSet.set(provider, false)
        deps.warn(
          `connector-hub: could not read the OAuth client secret of "${provider}": ${messageOf(error)}`,
        )
      }
      changed()
    },
    async configure(provider, input) {
      const entry = deps.providers.get(provider)
      if (entry?.kind === "oauth" && entry.client?.kind === "registered") {
        throw new Error(`${entry.name} registers its OAuth client itself`)
      }
      const change = parseOAuthClientChange(input)
      if (change.clientSecret.op === "set") {
        await deps.vault.writeClientSecret(provider, change.clientSecret.value)
        secretSet.set(provider, true)
      } else if (change.clientSecret.op === "clear") {
        await deps.vault.writeClientSecret(provider, undefined)
        secretSet.set(provider, false)
      }
      const client: ClientEntry | undefined =
        change.clientId === ""
          ? undefined
          : { clientId: change.clientId, authMethod: DEFAULT_METHOD }
      await deps.store.setClient(provider, client)
      changed()
    },
    async importClient(record, secret) {
      const written = await deps.store.importClient(record, () =>
        deps.vault.writeClientSecret(record.provider, secret),
      )
      if (!written) return false
      secretSet.set(record.provider, secret !== undefined)
      changed()
      return true
    },
    async register(provider, redirectUri, signal) {
      const entry = deps.providers.get(provider)
      if (entry === undefined || entry.kind !== "oauth") {
        throw new Error(`the provider "${provider}" does not sign in with OAuth`)
      }
      const rule = entry.client ?? { kind: "configured" }
      if (rule.kind !== "registered") {
        throw new Error(`${entry.name} sets up its OAuth client by hand in the connector settings`)
      }
      const registered = oauthClientRegistrationOf(
        await rule.register({ redirectUri }, signal),
        entry.name,
      )
      const replaced = deps.store.client(provider) !== undefined
      await deps.store.setClient(provider, {
        clientId: registered.clientId,
        authMethod: registered.tokenEndpointAuthMethod,
      })
      await deps.vault.writeClientSecret(
        provider,
        registered.tokenEndpointAuthMethod === "none" ? undefined : registered.clientSecret,
      )
      secretSet.set(provider, registered.tokenEndpointAuthMethod !== "none")
      if (replaced) {
        const reason = clientReplacedText(entry.name)
        for (const record of deps.store.list()) {
          if (record.provider === provider && record.status === "active") {
            await deps.store.setStatus(record.id, "needs-reauth", reason)
          }
        }
      }
      changed()
      return viewOf(provider)
    },
    async forget(provider) {
      const entry = deps.providers.get(provider)
      if (entry === undefined || entry.kind !== "oauth") {
        throw new Error(`the provider "${provider}" does not sign in with OAuth`)
      }
      const rule = entry.client ?? { kind: "configured" }
      if (rule.kind !== "registered") {
        throw new Error(`${entry.name} sets up its OAuth client by hand in the connector settings`)
      }
      const replaced = deps.store.client(provider) !== undefined
      await deps.store.setClient(provider, undefined)
      await deps.vault.writeClientSecret(provider, undefined)
      secretSet.delete(provider)
      if (replaced) {
        const reason = clientForgottenText(entry.name)
        for (const record of deps.store.list()) {
          if (record.provider === provider && record.status === "active") {
            await deps.store.setStatus(record.id, "needs-reauth", reason)
          }
        }
      }
      changed()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
