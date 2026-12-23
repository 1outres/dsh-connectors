import type { ZodError } from "zod"
import type {
  ClientImportResult,
  ConnectionImportResult,
  ConnectionImports,
  ConnectionMethod,
  ImportedClient,
  ImportedConnection,
  OAuthClientAuthMethod,
} from "../../contract"
import type { ConnectionProvider } from "../../contract/providers"
import {
  connectionGrantProblem,
  connectionIdProblem,
  credentialValuesProblem,
  oauthClientAuthMethodOf,
  oauthClientAuthMethodProblem,
  oauthClientIdProblem,
  oauthClientSecretProblem,
  secretValuesProblem,
} from "../../shared/accounts-imports"
import { SecretBytes } from "../../shared/secret-bytes"
import type { OAuthClients } from "./clients"
import {
  type CredentialSecretRecords,
  type CredentialSecrets,
  type SecretValueRecords,
  wipeSecrets,
} from "./credential-records"
import {
  type ClientRecord,
  type ConnectionRecord,
  clientRecordSchema,
  connectionRecordSchema,
} from "./domain"
import type { ConnectionProviders } from "./providers"
import type { ConnectionStore } from "./store"
import type { ConnectionVault } from "./vault"
import { connectionViewOf } from "./view"

export interface ConnectionImportsDeps {
  readonly store: Pick<ConnectionStore, "importConnection">
  readonly providers: Pick<ConnectionProviders, "get">
  readonly vault: Pick<ConnectionVault, "writeGrant" | "removeGrant">
  readonly credentialRecords: Pick<CredentialSecretRecords, "write" | "remove">
  readonly secretRecords: Pick<SecretValueRecords, "write" | "remove">
  readonly clients: Pick<OAuthClients, "importClient" | "view">
  readonly now: () => number
}

const invalidConnection = (problem: string): ConnectionImportResult => ({
  ok: false,
  refusal: { kind: "invalid", problem: { en: problem } },
})

const invalidClient = (problem: string): ClientImportResult => ({
  ok: false,
  refusal: { kind: "invalid", problem: { en: problem } },
})

const providerKindRefusal = (
  provider: ConnectionProvider,
  imported: ConnectionMethod,
): ConnectionImportResult => ({
  ok: false,
  refusal: {
    kind: "provider-kind",
    provider: provider.id,
    registered: provider.kind,
    imported,
  },
})

const issueText = (error: ZodError): string => {
  const issue = error.issues[0]
  const at = issue?.path.length ? ` at ${issue.path.map(String).join(".")}` : ""
  return `${issue?.message ?? "malformed"}${at}`
}

const secretValuesOf = (values: Readonly<Record<string, string>>): CredentialSecrets => {
  const encoder = new TextEncoder()
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, SecretBytes.from(encoder.encode(value))]),
  )
}

const connectionBase = (imported: ImportedConnection): Omit<ConnectionRecord, "authority"> => ({
  id: imported.id,
  provider: imported.provider,
  services: imported.services,
  label: imported.label,
  account: imported.account,
  status: imported.status,
  ...(imported.statusReason === undefined ? {} : { statusReason: imported.statusReason }),
  createdAt: imported.createdAt,
  authorizedAt: imported.authorizedAt,
})

export function createConnectionImports(deps: ConnectionImportsDeps): ConnectionImports {
  const storeConnection = async (
    record: ConnectionRecord,
    writeSecret: () => Promise<void>,
    removeSecret: () => Promise<void>,
  ): Promise<ConnectionImportResult> => {
    const parsed = connectionRecordSchema.safeParse(record)
    if (!parsed.success) return invalidConnection(issueText(parsed.error))
    const written = await deps.store.importConnection(parsed.data, writeSecret, removeSecret)
    if (!written) {
      return { ok: false, refusal: { kind: "id-exists", id: parsed.data.id } }
    }
    return { ok: true, connection: connectionViewOf(parsed.data) }
  }
  return {
    async connection(imported) {
      const idProblem = connectionIdProblem(imported.id)
      if (idProblem !== undefined) return invalidConnection(idProblem)
      if (typeof imported.provider !== "string") {
        return invalidConnection("the provider must be text")
      }
      const provider = deps.providers.get(imported.provider)
      if (provider === undefined) {
        return { ok: false, refusal: { kind: "provider-missing", provider: imported.provider } }
      }
      switch (imported.method) {
        case "oauth": {
          if (provider.kind !== "oauth") return providerKindRefusal(provider, imported.method)
          const problem = connectionGrantProblem(imported.grant)
          if (problem !== undefined) return invalidConnection(problem)
          const grant = imported.grant
          return storeConnection(
            {
              ...connectionBase(imported),
              authority: {
                kind: "oauth",
                issuer: imported.issuer,
                grantedScopes: imported.grantedScopes,
              },
            },
            () =>
              deps.vault.writeGrant(imported.id, {
                version: 1,
                refreshToken: grant.refreshToken,
                scopes: [...grant.scopes],
                subject: grant.subject,
                ...(grant.email === undefined ? {} : { email: grant.email }),
              }),
            () => deps.vault.removeGrant(imported.id),
          )
        }
        case "managed": {
          if (provider.kind !== "managed") return providerKindRefusal(provider, imported.method)
          return storeConnection(
            {
              ...connectionBase(imported),
              authority: { kind: "managed", reference: imported.reference },
            },
            async () => {},
            async () => {},
          )
        }
        case "credential": {
          if (provider.kind !== "credential") return providerKindRefusal(provider, imported.method)
          const problem = credentialValuesProblem(provider, imported.parameters, imported.secrets)
          if (problem !== undefined) return invalidConnection(problem)
          return storeConnection(
            {
              ...connectionBase(imported),
              authority: {
                kind: "credential",
                server: imported.server,
                parameters: imported.parameters,
              },
            },
            async () => {
              const values = secretValuesOf(imported.secrets)
              try {
                await deps.credentialRecords.write(imported.id, values)
              } finally {
                wipeSecrets(values)
              }
            },
            () => deps.credentialRecords.remove(imported.id),
          )
        }
        case "secret": {
          if (provider.kind !== "secret") return providerKindRefusal(provider, imported.method)
          const problem = secretValuesProblem(provider, imported.secrets)
          if (problem !== undefined) return invalidConnection(problem)
          return storeConnection(
            {
              ...connectionBase(imported),
              authority: { kind: "secret" },
            },
            async () => {
              const values = secretValuesOf(imported.secrets)
              try {
                await deps.secretRecords.write(imported.id, values)
              } finally {
                wipeSecrets(values)
              }
            },
            () => deps.secretRecords.remove(imported.id),
          )
        }
        default:
          return invalidConnection("the method must be oauth, managed, credential or secret")
      }
    },
    async client(imported: ImportedClient): Promise<ClientImportResult> {
      if (typeof imported.provider !== "string") {
        return invalidClient("the provider must be text")
      }
      const provider = deps.providers.get(imported.provider)
      if (provider === undefined) {
        return { ok: false, refusal: { kind: "provider-missing", provider: imported.provider } }
      }
      if (provider.kind !== "oauth") {
        return {
          ok: false,
          refusal: { kind: "provider-kind", provider: provider.id, registered: provider.kind },
        }
      }
      const idProblem = oauthClientIdProblem(imported.clientId)
      if (idProblem !== undefined) return invalidClient(idProblem)
      let authMethod: OAuthClientAuthMethod | undefined
      if (imported.authMethod !== undefined) {
        const problem = oauthClientAuthMethodProblem(imported.authMethod)
        if (problem !== undefined) return invalidClient(problem)
        authMethod = oauthClientAuthMethodOf(imported.authMethod)
      }
      if (imported.clientSecret !== undefined) {
        const problem = oauthClientSecretProblem(imported.clientSecret)
        if (problem !== undefined) return invalidClient(problem)
      }
      if (authMethod === "none" && imported.clientSecret !== undefined) {
        return invalidClient("a client that authenticates with no secret cannot have a secret")
      }
      const updatedAt = imported.updatedAt === undefined ? deps.now() : imported.updatedAt
      if (!Number.isInteger(updatedAt) || updatedAt < 0) {
        return invalidClient("updatedAt must be a non-negative whole number")
      }
      const record: ClientRecord = {
        provider: imported.provider,
        clientId: imported.clientId,
        ...(authMethod === undefined ? {} : { authMethod }),
        updatedAt,
      }
      const parsed = clientRecordSchema.safeParse(record)
      if (!parsed.success) return invalidClient(issueText(parsed.error))
      const written = await deps.clients.importClient(parsed.data, imported.clientSecret)
      if (!written) {
        return { ok: false, refusal: { kind: "client-exists", provider: imported.provider } }
      }
      return { ok: true, client: deps.clients.view(imported.provider) }
    },
  }
}
