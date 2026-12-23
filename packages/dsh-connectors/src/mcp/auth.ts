import { type CredentialHttp, type OAuthAccess, SecretBytes } from "../contract"
import { MCP_MAX_RESPONSE_BYTES, MCP_NEEDS_SIGN_IN_TEXT } from "./constants"
import type { McpHttpSender } from "./http"

export interface McpHttpAccess {
  readonly kind: "http"
  readonly sender: McpHttpSender
}

export type McpSecretValues = Readonly<Record<string, SecretBytes>>

export interface McpSecretAccess {
  readonly kind: "secret"
  readonly values: McpSecretValues
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export function mcpHttpAccessOf(value: unknown): McpHttpAccess {
  if (
    !isRecord(value) ||
    value.kind !== "http" ||
    !isRecord(value.sender) ||
    typeof value.sender.send !== "function"
  ) {
    throw new Error("this account is not an account of an MCP server")
  }
  const sender = value.sender as { readonly send: McpHttpSender["send"] }
  return { kind: "http", sender: { send: (request) => sender.send(request) } }
}

export function mcpSecretAccessOf(value: unknown): McpSecretAccess {
  if (
    !isRecord(value) ||
    value.kind !== "secret" ||
    !isRecord(value.values) ||
    Object.values(value.values).some((entry) => !(entry instanceof SecretBytes))
  ) {
    throw new Error("this account has no secret values")
  }
  const values: Record<string, SecretBytes> = {}
  for (const [key, entry] of Object.entries(value.values)) {
    if (!(entry instanceof SecretBytes)) {
      throw new Error("this account has no secret values")
    }
    values[key] = entry
  }
  return { kind: "secret", values }
}

export function mcpOAuthAccessOf(value: unknown): OAuthAccess {
  if (!isRecord(value) || typeof value.token !== "function" || typeof value.reject !== "function") {
    throw new Error("this account does not sign in with OAuth")
  }
  const token = value.token as OAuthAccess["token"]
  const reject = value.reject as OAuthAccess["reject"]
  return {
    token: (options) => token(options),
    reject: (reason) => reject(reason),
  }
}

const withoutContentType = (headers: Readonly<Record<string, string>>) =>
  Object.fromEntries(
    Object.entries(headers).filter(([name]) => name.toLowerCase() !== "content-type"),
  )

export function mcpCredentialAccess(http: CredentialHttp): McpHttpAccess {
  return {
    kind: "http",
    sender: {
      async send(request) {
        const response = await http.request({
          method: request.method,
          path: "",
          headers: withoutContentType(request.headers),
          ...(request.body === undefined
            ? {}
            : { body: { kind: "bytes", type: "application/json", data: request.body } }),
          maxResponseBytes: MCP_MAX_RESPONSE_BYTES,
          timeoutMs: request.timeoutMs,
          signal: request.signal,
        })
        return { status: response.status, headers: response.headers, body: response.body }
      },
    },
  }
}

function challengeOf(headers: Readonly<Record<string, string>>): Map<string, string> {
  const entry = Object.entries(headers).find(([name]) => name.toLowerCase() === "www-authenticate")
  const value = entry?.[1] ?? ""
  const parameters = new Map<string, string>()
  const pattern = /([a-zA-Z_][a-zA-Z0-9_-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^,\s]+))/g
  for (const match of value.matchAll(pattern)) {
    const name = match[1]
    if (name === undefined) continue
    parameters.set(name.toLowerCase(), match[2] ?? match[3] ?? "")
  }
  return parameters
}

function refusedInsufficientScope(response: {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
}): void {
  if (response.status !== 403) return
  const challenge = challengeOf(response.headers)
  if (challenge.get("error") !== "insufficient_scope") return
  const scope = challenge.get("scope")
  throw new Error(
    scope === undefined || scope === ""
      ? "The MCP server needs a permission this account does not have."
      : `The MCP server needs the scope "${scope}", which this account does not have.`,
  )
}

const authorized = (
  headers: Readonly<Record<string, string>>,
  token: string,
): Record<string, string> => ({
  ...headers,
  authorization: `Bearer ${token}`,
})

export function mcpOAuthSender(access: OAuthAccess, base: McpHttpSender): McpHttpSender {
  return {
    async send(request) {
      const first = await base.send({
        ...request,
        headers: authorized(request.headers, await access.token()),
      })
      if (first.status !== 401) {
        refusedInsufficientScope(first)
        return first
      }
      const refreshed = await access.token({ refresh: true })
      const second = await base.send({
        ...request,
        headers: authorized(request.headers, refreshed),
      })
      if (second.status !== 401) {
        refusedInsufficientScope(second)
        return second
      }
      await access.reject(MCP_NEEDS_SIGN_IN_TEXT)
      throw new Error(MCP_NEEDS_SIGN_IN_TEXT.en)
    },
  }
}
