import type {
  ConnectionAccount,
  ConnectionMethod,
  ConnectionStatus,
  ConnectionView,
  OAuthClientAuthMethod,
  OAuthClientView,
} from "./connections"
import type {
  ConnectorEntry,
  ConnectorScope,
  EntrySource,
  EntryValues,
  TargetOverride,
} from "./entries"
import type { EntryRefusal } from "./hub"
import type { ConnectorJson, ConnectorText } from "./json"
import type { ApprovalToken, TargetRef } from "./targets"
import type { ConnectorPreview } from "./tools"

export interface ImportedOverride {
  readonly target: TargetRef
  readonly override: TargetOverride
}

export interface ImportedEntry {
  readonly source: EntrySource
  readonly state?: ConnectorJson
  readonly scope: ConnectorScope
  readonly base: EntryValues
  readonly initially?: Readonly<Record<string, boolean>>
  readonly createdAt: number
  readonly overrides?: readonly ImportedOverride[]
}

export type EntryImportRefusal =
  | EntryRefusal
  | { readonly kind: "invalid-state"; readonly problem: ConnectorText }
  | {
      readonly kind: "invalid-override"
      readonly target: TargetRef
      readonly problem: ConnectorText
    }
  | {
      readonly kind: "override-target"
      readonly target: TargetRef
      readonly reason: ConnectorText
    }

export type EntryImportResult =
  | { readonly ok: true; readonly entry: ConnectorEntry }
  | { readonly ok: false; readonly refusal: EntryImportRefusal }

export interface ConnectionGrantSecret {
  readonly version: 1
  readonly refreshToken: string
  readonly scopes: readonly string[]
  readonly subject: string
  readonly email?: string
}

export interface ImportedConnectionBase {
  readonly id: string
  readonly provider: string
  readonly services: readonly string[]
  readonly label: string
  readonly account: ConnectionAccount
  readonly status: ConnectionStatus
  readonly statusReason?: ConnectorText
  readonly createdAt: number
  readonly authorizedAt: number
}

export interface ImportedOAuthConnection extends ImportedConnectionBase {
  readonly method: "oauth"
  readonly issuer: string
  readonly grantedScopes: readonly string[]
  readonly grant: ConnectionGrantSecret
}

export interface ImportedManagedConnection extends ImportedConnectionBase {
  readonly method: "managed"
  readonly reference: ConnectorJson
}

export interface ImportedCredentialConnection extends ImportedConnectionBase {
  readonly method: "credential"
  readonly server: string
  readonly parameters: Readonly<Record<string, string>>
  readonly secrets: Readonly<Record<string, string>>
}

export interface ImportedSecretConnection extends ImportedConnectionBase {
  readonly method: "secret"
  readonly secrets: Readonly<Record<string, string>>
}

export type ImportedConnection =
  | ImportedOAuthConnection
  | ImportedManagedConnection
  | ImportedCredentialConnection
  | ImportedSecretConnection

export type ConnectionImportRefusal =
  | { readonly kind: "id-exists"; readonly id: string }
  | { readonly kind: "provider-missing"; readonly provider: string }
  | {
      readonly kind: "provider-kind"
      readonly provider: string
      readonly registered: ConnectionMethod
      readonly imported: ConnectionMethod
    }
  | { readonly kind: "invalid"; readonly problem: ConnectorText }

export type ConnectionImportResult =
  | { readonly ok: true; readonly connection: ConnectionView }
  | { readonly ok: false; readonly refusal: ConnectionImportRefusal }

export interface ImportedClient {
  readonly provider: string
  readonly clientId: string
  readonly authMethod?: OAuthClientAuthMethod
  readonly clientSecret?: string
  readonly updatedAt?: number
}

export type ClientImportRefusal =
  | { readonly kind: "client-exists"; readonly provider: string }
  | { readonly kind: "provider-missing"; readonly provider: string }
  | {
      readonly kind: "provider-kind"
      readonly provider: string
      readonly registered: ConnectionMethod
    }
  | { readonly kind: "invalid"; readonly problem: ConnectorText }

export type ClientImportResult =
  | { readonly ok: true; readonly client: OAuthClientView }
  | { readonly ok: false; readonly refusal: ClientImportRefusal }

export interface ConnectionImports {
  connection(imported: ImportedConnection): Promise<ConnectionImportResult>
  client(imported: ImportedClient): Promise<ClientImportResult>
}

export interface ImportedPendingCall {
  readonly target: TargetRef
  readonly entryId: string
  readonly toolName: string
  readonly args: ConnectorJson
  readonly account?: string
  readonly preview: ConnectorPreview
  readonly snapshot?: ConnectorJson
  readonly sessionId?: string
  readonly sessionClass?: string
  readonly createdAt: number
  readonly ttlMs: number
  readonly approvedAt?: number
}

export type PendingCallImportResult =
  | { readonly ok: true; readonly token: ApprovalToken }
  | { readonly ok: false; readonly reason: ConnectorText }

export interface ConnectorImports extends ConnectionImports {
  entry(imported: ImportedEntry): Promise<EntryImportResult>
  pendingCall(imported: ImportedPendingCall): Promise<PendingCallImportResult>
}
