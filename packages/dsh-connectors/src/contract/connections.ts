import type { ConnectorText } from "./json"

export const CONNECTION_METHODS = ["oauth", "managed", "credential", "secret"] as const

export type ConnectionMethod = (typeof CONNECTION_METHODS)[number]

export type ConnectionStatus = "active" | "needs-reauth" | "revoked" | "error"

export interface ConnectionAccount {
  readonly subject: string
  readonly email?: string
  readonly name?: string
}

export interface ConnectionInfo {
  readonly id: string
  readonly provider: string
  readonly method: ConnectionMethod
  readonly services: readonly string[]
  readonly label: string
  readonly account: ConnectionAccount
  readonly status: ConnectionStatus
  readonly statusReason?: ConnectorText
  readonly createdAt: number
  readonly authorizedAt: number
}

export interface ConnectorConnection<Access> {
  readonly info: ConnectionInfo
  readonly access: Access
}

export interface OAuthAccess {
  token(options?: { readonly refresh?: boolean }): Promise<string>
  reject(reason: ConnectorText): Promise<void>
}

export type ConnectorAccountRule =
  | { readonly kind: "oauth"; readonly provider: string; readonly scopes: readonly string[] }
  | { readonly kind: "managed"; readonly provider: string }
  | { readonly kind: "credential"; readonly provider: string }
  | { readonly kind: "secret"; readonly provider: string }
