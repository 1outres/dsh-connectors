import type {
  ConnectorJson,
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import { GitHubError, type GitHubFailure } from "./failure"

export const MAX_ANSWER_BYTES = 8 * 1024 * 1024
export const CALL_TIMEOUT_MS = 30_000
export const API_VERSION = "2022-11-28"
export const ACCEPT = "application/vnd.github+json"

export type GitHubMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export interface GitHubRequest {
  readonly method: GitHubMethod
  readonly path: string
  readonly query?: Readonly<Record<string, string>>
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: ConnectorJson
}

export interface GitHubCallOptions {
  readonly notifications?: boolean
  readonly expectRedirect?: boolean
}

export type GitHubReply =
  | {
      readonly kind: "json"
      readonly value: unknown
      readonly status: number
      readonly headers: Readonly<Record<string, string>>
    }
  | {
      readonly kind: "empty"
      readonly status: number
      readonly headers: Readonly<Record<string, string>>
    }
  | {
      readonly kind: "not-modified"
      readonly status: number
      readonly headers: Readonly<Record<string, string>>
    }
  | {
      readonly kind: "redirect"
      readonly status: number
      readonly headers: Readonly<Record<string, string>>
      readonly location: string | undefined
    }

export interface GitHubApi {
  call(
    request: GitHubRequest,
    signal: AbortSignal,
    options?: GitHubCallOptions,
  ): Promise<GitHubReply>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined

function jsonOf(body: Uint8Array): unknown {
  if (body.byteLength === 0) return undefined
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    return undefined
  }
}

function messagesOf(value: unknown): readonly string[] {
  if (!isRecord(value)) return []
  const messages: string[] = []
  const message = stringOf(value.message)
  if (message !== undefined) messages.push(message)
  if (!Array.isArray(value.errors)) return messages
  for (const entry of value.errors) {
    if (typeof entry === "string") {
      messages.push(entry)
      continue
    }
    if (!isRecord(entry)) continue
    const item = stringOf(entry.message)
    const field = stringOf(entry.field)
    const code = stringOf(entry.code)
    if (item !== undefined) messages.push(field === undefined ? item : `${field}: ${item}`)
    else if (code !== undefined) messages.push(field === undefined ? code : `${field}: ${code}`)
  }
  return [...new Set(messages)]
}

function messageOf(value: unknown): string {
  return isRecord(value) && typeof value.message === "string" ? value.message : ""
}

function integerOf(value: string | undefined): number | undefined {
  if (value === undefined || !/^\d+$/.test(value.trim())) return undefined
  return Number(value.trim())
}

function scopesOf(headers: Readonly<Record<string, string>>): readonly string[] | undefined {
  const header = headers["x-oauth-scopes"]
  if (header === undefined) return undefined
  return header
    .split(",")
    .map((scope) => scope.trim())
    .filter((scope) => scope !== "")
}

function limitedOf(response: CredentialResponse, message: string): GitHubFailure | undefined {
  const { headers } = response
  if (headers["x-ratelimit-remaining"] === "0") {
    const resetAt = integerOf(headers["x-ratelimit-reset"])
    const retryAfterSeconds = integerOf(headers["retry-after"])
    return {
      kind: "limited",
      status: response.status,
      ...(resetAt === undefined ? {} : { resetAt }),
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    }
  }
  const retryAfterSeconds = integerOf(headers["retry-after"])
  if (retryAfterSeconds !== undefined) {
    return { kind: "limited", status: response.status, retryAfterSeconds }
  }
  if (message.toLowerCase().includes("secondary rate limit")) {
    return { kind: "limited", status: response.status, retryAfterSeconds: 60 }
  }
  return undefined
}

function forbiddenOf(
  response: CredentialResponse,
  value: unknown,
  message: string,
  notifications: boolean,
): GitHubFailure {
  const limited = limitedOf(response, message)
  if (limited !== undefined) return limited
  const acceptedPermissions = response.headers["x-accepted-github-permissions"]
  const scopes = scopesOf(response.headers)
  if (
    notifications &&
    (scopes === undefined || !scopes.some((scope) => scope === "notifications" || scope === "repo"))
  ) {
    return {
      kind: "notifications",
      status: response.status,
      tokenKind: scopes === undefined ? "fine-grained" : "classic",
    }
  }
  const lower = message.toLowerCase()
  if (lower.includes("saml") || lower.includes("sso") || lower.includes("single sign-on")) {
    return { kind: "forbidden", status: response.status, reason: "sso", message }
  }
  if (lower.includes("archived")) {
    return { kind: "forbidden", status: response.status, reason: "archived", message }
  }
  if (lower.includes("protected branch") || lower.includes("branch protection")) {
    return { kind: "forbidden", status: response.status, reason: "protected", message }
  }
  if (
    acceptedPermissions !== undefined ||
    lower.includes("resource not accessible") ||
    lower.includes("permission")
  ) {
    return {
      kind: "forbidden",
      status: response.status,
      reason: "permission",
      message,
      ...(acceptedPermissions === undefined ? {} : { acceptedPermissions }),
    }
  }
  const errors = messagesOf(value)
  return {
    kind: "forbidden",
    status: response.status,
    reason: "other",
    message: errors.length === 0 ? message : errors.join("; "),
  }
}

function failureOf(
  response: CredentialResponse,
  options: GitHubCallOptions,
): GitHubFailure | undefined {
  const { status } = response
  if (status === 304) return undefined
  if (status >= 300 && status < 400) {
    return { kind: "redirected", status, location: response.headers.location }
  }
  if (status === 401) return { kind: "rejected", status }
  if (status === 404) {
    return { kind: "not-found", status, message: messageOf(jsonOf(response.body)) }
  }
  if (status === 405) {
    return { kind: "not-mergeable", status, message: messageOf(jsonOf(response.body)) }
  }
  if (status === 409) {
    return { kind: "conflict", status, message: messageOf(jsonOf(response.body)) }
  }
  if (status === 422) {
    if (response.truncated) return { kind: "too-large", limit: MAX_ANSWER_BYTES }
    const messages = messagesOf(jsonOf(response.body))
    return {
      kind: "invalid",
      status,
      messages: messages.length === 0 ? ["validation failed"] : messages,
    }
  }
  if (status === 429) {
    const resetAt = integerOf(response.headers["x-ratelimit-reset"])
    const retryAfterSeconds = integerOf(response.headers["retry-after"])
    return {
      kind: "limited",
      status,
      ...(resetAt === undefined ? {} : { resetAt }),
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    }
  }
  if (status === 403) {
    const value = jsonOf(response.body)
    const message = messageOf(value)
    return forbiddenOf(response, value, message, options.notifications === true)
  }
  if (status < 200 || status >= 300) {
    if (response.truncated) return { kind: "too-large", limit: MAX_ANSWER_BYTES }
    const message = messageOf(jsonOf(response.body))
    const errors = messagesOf(jsonOf(response.body))
    return {
      kind: "failed",
      status,
      message: message !== "" ? message : errors.join("; "),
    }
  }
  return undefined
}

function replyOf(
  request: GitHubRequest,
  response: CredentialResponse,
  options: GitHubCallOptions,
): GitHubReply {
  if (response.status === 304) {
    return { kind: "not-modified", status: 304, headers: response.headers }
  }
  if (response.status >= 300 && response.status < 400) {
    if (options.expectRedirect === true) {
      return {
        kind: "redirect",
        status: response.status,
        headers: response.headers,
        location: response.headers.location,
      }
    }
  }
  const failure = failureOf(response, options)
  if (failure !== undefined) throw new GitHubError(failure)
  if (response.truncated) throw new GitHubError({ kind: "too-large", limit: MAX_ANSWER_BYTES })
  if (response.status === 204 || response.status === 205) {
    return { kind: "empty", status: response.status, headers: response.headers }
  }
  if (response.body.byteLength === 0) {
    return { kind: "empty", status: response.status, headers: response.headers }
  }
  const value = jsonOf(response.body)
  if (value === undefined) {
    throw new GitHubError({ kind: "unexpected", path: request.path, problem: "it is not JSON" })
  }
  return { kind: "json", value, status: response.status, headers: response.headers }
}

function requestOf(request: GitHubRequest, signal: AbortSignal): CredentialRequest {
  return {
    method: request.method,
    path: request.path,
    ...(request.query === undefined ? {} : { query: request.query }),
    headers: {
      accept: ACCEPT,
      "x-github-api-version": API_VERSION,
      ...request.headers,
    },
    ...(request.body === undefined ? {} : { body: { kind: "json", value: request.body } }),
    maxResponseBytes: MAX_ANSWER_BYTES,
    timeoutMs: CALL_TIMEOUT_MS,
    signal,
  }
}

export function createGitHubApi(http: CredentialHttp): GitHubApi {
  return {
    async call(request, signal, options = {}) {
      const response = await http.request(requestOf(request, signal))
      return replyOf(request, response, options)
    },
  }
}
