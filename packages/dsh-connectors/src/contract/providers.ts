import type { SecretBytes } from "../shared/secret-bytes"
import type {
  ConnectionAccount,
  ConnectionIdentity,
  ConnectionInfo,
  ConnectionProviderReadiness,
  CredentialField,
  CredentialServerRule,
  ManagedSignInStep,
  OAuthClientRegistration,
} from "./connections"
import type { ConnectorJson, ConnectorText } from "./json"

export { SecretBytes } from "../shared/secret-bytes"

export interface ConnectionProviderBase {
  readonly id: string
  readonly name: string
  readonly services?: readonly string[]
  readonly identity?: ConnectionIdentity
  readonly development?: boolean
  readonly guide?: string
}

export type ConnectionProvider =
  | OAuthConnectionProvider
  | ManagedConnectionProvider<unknown>
  | CredentialConnectionProvider<unknown>
  | SecretConnectionProvider<unknown>

export interface OAuthConnectionProvider extends ConnectionProviderBase {
  readonly kind: "oauth"
  readonly oauth: ConnectionOAuth
  readonly client?: OAuthClientRule
  identify?(accessToken: string, signal: AbortSignal): Promise<ConnectionAccount>
}

export interface OAuthClientRegistrationRequest {
  readonly redirectUri: string
}

export type OAuthClientRule =
  | { readonly kind: "configured" }
  | {
      readonly kind: "registered"
      register(
        request: OAuthClientRegistrationRequest,
        signal: AbortSignal,
      ): Promise<OAuthClientRegistration>
    }

export interface ConnectionOAuth {
  readonly authorizationEndpoint: string
  readonly tokenEndpoint: string
  readonly revocationEndpoint?: string
  readonly identityScopes: readonly string[]
  readonly authorizationParameters?: Readonly<Record<string, string>>
  readonly tokenParameters?: Readonly<Record<string, string>>
}

export interface ManagedConnectionProvider<H> extends ConnectionProviderBase {
  readonly kind: "managed"
  readonly readiness: ManagedReadinessSource
  readonly signIn: ManagedSignIn
  readonly accounts: ManagedAccountStates
  open(account: ManagedAccount, signal: AbortSignal): Promise<ManagedOpening<H>>
  remove(account: ManagedAccount, signal: AbortSignal): Promise<ManagedRemoval>
}

export interface ManagedReadinessSource {
  read(): ConnectionProviderReadiness
  subscribe(listener: () => void): () => void
}

export interface ManagedAccount {
  readonly connectionId: string
  readonly subject: string
  readonly reference: ConnectorJson
}

export interface ManagedSignIn {
  begin(request: ManagedSignInRequest, signal: AbortSignal): Promise<ManagedSignInSession>
}

export interface ManagedSignInRequest {
  readonly again?: ManagedAccount
}

export interface ManagedSignInSession {
  readonly first: ManagedSignInStep
  submit(stepId: string, answer: ManagedAnswer, signal: AbortSignal): Promise<ManagedSignInTurn>
  end(outcome: ManagedSignInOutcome): Promise<void>
}

export type ManagedSignInOutcome = "kept" | "discarded" | "stopped"

export type ManagedSignInTurn =
  | { readonly kind: "step"; readonly step: ManagedSignInStep; readonly problem?: ConnectorText }
  | {
      readonly kind: "done"
      readonly account: ConnectionAccount
      readonly reference: ConnectorJson
    }
  | { readonly kind: "failed"; readonly reason: ConnectorText }

export interface ManagedAnswer {
  readonly text: Readonly<Record<string, string>>
  readonly secrets: Readonly<Record<string, SecretBytes>>
}

export interface ManagedAccountStates {
  read(subject: string): ManagedAccountState
  subscribe(listener: (subject: string) => void): () => void
}

export type ManagedAccountState =
  | { readonly kind: "active" }
  | { readonly kind: "signed-out"; readonly reason: string }
  | { readonly kind: "missing" }
  | { readonly kind: "failing"; readonly reason: string }

export type ManagedOpening<H> =
  | { readonly ok: true; readonly access: H; release(): Promise<void> }
  | { readonly ok: false; readonly reason: string }

export type ManagedRemoval =
  { readonly removed: true } | { readonly removed: false; readonly reason: string }

export interface CredentialConnectionProvider<H> extends ConnectionProviderBase {
  readonly kind: "credential"
  readonly server: CredentialServerRule
  readonly fields: readonly CredentialField[]
  readonly http: CredentialHttpScheme
  verify(check: CredentialCheck, signal: AbortSignal): Promise<CredentialVerification>
  open(opened: CredentialOpened): H
}

export interface SecretConnectionProvider<H> extends ConnectionProviderBase {
  readonly kind: "secret"
  readonly fields: readonly CredentialField[]
  open(opened: SecretOpened): H
}

export interface SecretOpened {
  readonly info: ConnectionInfo
  readonly values: Readonly<Record<string, SecretBytes>>
}

export type CredentialAuthorization =
  { readonly kind: "bearer" } | { readonly kind: "header"; readonly name: string }

export interface CredentialHttpScheme {
  readonly secret: string
  readonly authorization: CredentialAuthorization
  readonly rejected: readonly number[]
}

export interface CredentialCheck {
  readonly server: string
  readonly parameters: Readonly<Record<string, string>>
  readonly http: CredentialHttp
}

export type CredentialVerification =
  | { readonly ok: true; readonly account?: ConnectionAccount; readonly label?: string }
  | { readonly ok: false; readonly reason: ConnectorText }

export interface CredentialOpened {
  readonly info: ConnectionInfo
  readonly server: string
  readonly parameters: Readonly<Record<string, string>>
  readonly http: CredentialHttp
}

export interface CredentialHttp {
  request(request: CredentialRequest): Promise<CredentialResponse>
}

export type CredentialMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export type CredentialBody =
  | { readonly kind: "json"; readonly value: ConnectorJson }
  | { readonly kind: "bytes"; readonly type: string; readonly data: Uint8Array }

export interface CredentialRequestBase {
  readonly method: CredentialMethod
  readonly query?: Readonly<Record<string, string | readonly string[]>>
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: CredentialBody
  readonly maxResponseBytes: number
  readonly timeoutMs: number
  readonly signal: AbortSignal
}

export type CredentialRequest =
  | (CredentialRequestBase & { readonly path: string; readonly segments?: never })
  | (CredentialRequestBase & { readonly path?: never; readonly segments: readonly string[] })

export interface CredentialResponse {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: Uint8Array
  readonly truncated: boolean
}

export const CREDENTIAL_METHODS: readonly CredentialMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]

export const MAX_CREDENTIAL_RESPONSE_BYTES = 32 * 1024 * 1024

export const MAX_CREDENTIAL_TIMEOUT_MS = 120_000

export const MAX_CREDENTIAL_QUERY_VALUES = 100
