import type {
  ConnectorJson,
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import { LinearError, type LinearFailure } from "./failure"

export const MAX_ANSWER_BYTES = 32 * 1024 * 1024
export const CALL_TIMEOUT_MS = 30_000

export type LinearQueryVariables = Readonly<Record<string, ConnectorJson>>

export interface LinearQuery {
  readonly name: string
  readonly query: string
  readonly variables: LinearQueryVariables
}

export interface LinearApi {
  call(query: LinearQuery, signal: AbortSignal): Promise<unknown>
}

interface GraphqlError {
  readonly message: string
  readonly userPresentableMessage: string | undefined
  readonly code: string | undefined
  readonly type: string | undefined
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined

function jsonOf(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    return undefined
  }
}

function errorsOf(value: unknown): readonly GraphqlError[] {
  if (!isRecord(value) || !Array.isArray(value.errors)) return []
  return value.errors.flatMap((entry): readonly GraphqlError[] => {
    if (!isRecord(entry)) return []
    const extensions = isRecord(entry.extensions) ? entry.extensions : {}
    const message = textOf(entry.message) ?? ""
    const userPresentableMessage = textOf(extensions.userPresentableMessage)
    const code = textOf(extensions.code)
    const type = textOf(extensions.type)?.toLowerCase()
    return [{ message, userPresentableMessage, code, type }]
  })
}

const messagesOf = (errors: readonly GraphqlError[]): readonly string[] =>
  errors.flatMap((error) => {
    const message = error.userPresentableMessage ?? error.message
    return message === "" ? [] : [message]
  })

const retryAfterOf = (headers: Readonly<Record<string, string>>): number | undefined => {
  const value = headers["retry-after"]
  return value !== undefined && /^\d+$/.test(value.trim()) ? Number(value.trim()) : undefined
}

const resetAtOf = (headers: Readonly<Record<string, string>>): string | undefined =>
  textOf(headers["x-ratelimit-requests-reset"])

const anyCode = (errors: readonly GraphqlError[], code: string): boolean =>
  errors.some((error) => error.code === code)

const anyType = (errors: readonly GraphqlError[], type: string): boolean =>
  errors.some((error) => error.type === type)

const mentionsNotFound = (errors: readonly GraphqlError[]): boolean =>
  errors.some((error) => /not found|does not exist|not exist/i.test(error.message))

function limitedFailure(
  status: number,
  response: CredentialResponse,
  errors: readonly GraphqlError[],
): LinearFailure {
  return {
    kind: "limited",
    status,
    retryAfterSeconds: retryAfterOf(response.headers),
    resetAt: resetAtOf(response.headers),
    messages: messagesOf(errors),
  }
}

function errorsFailure(
  status: number,
  response: CredentialResponse,
  errors: readonly GraphqlError[],
): LinearFailure {
  if (
    status === 401 ||
    anyCode(errors, "AUTHENTICATION_ERROR") ||
    anyType(errors, "authentication error")
  ) {
    return { kind: "rejected", status }
  }
  if (status === 429 || anyCode(errors, "RATELIMITED") || anyType(errors, "ratelimited")) {
    return limitedFailure(status, response, errors)
  }
  if (
    status === 403 ||
    anyType(errors, "forbidden") ||
    anyType(errors, "feature not accessible") ||
    anyCode(errors, "FORBIDDEN") ||
    anyCode(errors, "FEATURE_NOT_ACCESSIBLE")
  ) {
    return { kind: "forbidden", status, messages: messagesOf(errors) }
  }
  if (status === 404 || mentionsNotFound(errors)) {
    return { kind: "not-found", status, messages: messagesOf(errors) }
  }
  if (
    anyType(errors, "invalid input") ||
    anyType(errors, "user error") ||
    anyType(errors, "graphql error") ||
    anyCode(errors, "INVALID_INPUT") ||
    anyCode(errors, "GRAPHQL_VALIDATION_FAILED")
  ) {
    return { kind: "invalid", status, messages: messagesOf(errors) }
  }
  if (status >= 500 || anyType(errors, "internal error") || anyType(errors, "network error")) {
    return { kind: "failed", status, messages: messagesOf(errors) }
  }
  return { kind: "failed", status, messages: messagesOf(errors) }
}

function statusFailure(status: number, response: CredentialResponse): LinearFailure {
  if (status === 401) return { kind: "rejected", status }
  if (status === 429) return limitedFailure(status, response, [])
  if (status === 403) return { kind: "forbidden", status, messages: [] }
  if (status === 404) return { kind: "not-found", status, messages: [] }
  return { kind: "failed", status, messages: [] }
}

export function replyOf(where: string, response: CredentialResponse): unknown {
  const value = jsonOf(response.body)
  const errors = errorsOf(value)
  if (errors.length > 0) {
    throw new LinearError(errorsFailure(response.status, response, errors))
  }
  if (response.status < 200 || response.status >= 300) {
    throw new LinearError(statusFailure(response.status, response))
  }
  if (response.truncated) {
    throw new LinearError({ kind: "too-large", limit: MAX_ANSWER_BYTES })
  }
  if (value === undefined) {
    throw new LinearError({ kind: "unexpected", where, problem: "it is not JSON" })
  }
  if (!isRecord(value) || !isRecord(value.data)) {
    throw new LinearError({
      kind: "unexpected",
      where,
      problem: "it has no data object",
    })
  }
  return value.data
}

function requestOf(query: LinearQuery, signal: AbortSignal): CredentialRequest {
  return {
    method: "POST",
    path: "",
    headers: { accept: "application/json" },
    body: {
      kind: "json",
      value: {
        operationName: query.name,
        query: query.query,
        variables: query.variables,
      },
    },
    maxResponseBytes: MAX_ANSWER_BYTES,
    timeoutMs: CALL_TIMEOUT_MS,
    signal,
  }
}

export function createLinearApi(http: CredentialHttp): LinearApi {
  return {
    async call(query, signal) {
      return replyOf(query.name, await http.request(requestOf(query, signal)))
    },
  }
}
