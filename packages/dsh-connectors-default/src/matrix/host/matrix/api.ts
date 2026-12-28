import type {
  CredentialBody,
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import { MatrixError, type MatrixFailure } from "./failure"

export const MAX_ANSWER_BYTES = 32 * 1024 * 1024
export const CALL_TIMEOUT_MS = 30_000
export const MEDIA_TIMEOUT_MS = 120_000

export interface MatrixRequest {
  readonly method: "GET" | "POST" | "PUT" | "DELETE"
  readonly path: string
  readonly query?: Readonly<Record<string, string | readonly string[]>>
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: CredentialBody
  readonly maxResponseBytes?: number
  readonly timeoutMs?: number
  readonly signal: AbortSignal
}

export interface MatrixApi {
  call(request: MatrixRequest): Promise<unknown>
  raw(request: MatrixRequest): Promise<CredentialResponse>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function parseJson(body: Uint8Array): unknown {
  try {
    const text = new TextDecoder().decode(body)
    return JSON.parse(text === "" ? "{}" : text) as unknown
  } catch {
    return undefined
  }
}

interface ErrorFields {
  readonly errcode: string
  readonly message: string
  readonly retryAfterMs?: number
  readonly adminContact?: string
}

function errorFieldsOf(response: CredentialResponse): ErrorFields {
  const value = parseJson(response.body)
  if (!isRecord(value)) return { errcode: "", message: "" }
  const retry = value.retry_after_ms
  const adminContact = value.admin_contact
  return {
    errcode: typeof value.errcode === "string" ? value.errcode : "",
    message: typeof value.error === "string" ? value.error : "",
    ...(typeof retry === "number" && Number.isFinite(retry) && retry >= 0
      ? { retryAfterMs: retry }
      : {}),
    ...(typeof adminContact === "string" && adminContact !== "" ? { adminContact } : {}),
  }
}

function retryAfterSecondsOf(response: CredentialResponse): number | undefined {
  const value = response.headers["retry-after"]
  if (value === undefined || !/^\d+$/.test(value.trim())) return undefined
  return Number(value.trim())
}

function failureOf(response: CredentialResponse, maxBytes: number): MatrixFailure {
  if (response.status >= 300 && response.status < 400) {
    return {
      kind: "redirected",
      status: response.status,
      ...(response.headers.location === undefined ? {} : { location: response.headers.location }),
    }
  }
  const fields = errorFieldsOf(response)
  const status = response.status
  const base = { status, errcode: fields.errcode, message: fields.message }
  if (
    fields.errcode === "M_UNKNOWN_TOKEN" ||
    fields.errcode === "M_MISSING_TOKEN" ||
    status === 401
  ) {
    return { kind: "rejected", ...base }
  }
  if (status === 403) return { kind: "forbidden", ...base }
  if (fields.errcode === "M_RESOURCE_LIMIT_EXCEEDED") {
    return {
      kind: "failed",
      ...base,
      message:
        fields.adminContact === undefined
          ? fields.message
          : `${fields.message} The homeserver administrator can be reached at ${fields.adminContact}.`,
    }
  }
  if (fields.errcode === "M_UNRECOGNIZED" || status === 405) {
    return { kind: "unsupported", ...base }
  }
  if (status === 404) return { kind: "not-found", ...base }
  if (fields.errcode === "M_DUPLICATE_ANNOTATION") return { kind: "duplicate", ...base }
  if (fields.errcode === "M_TOO_LARGE" || status === 413) return { kind: "too-large", ...base }
  if (fields.errcode === "M_LIMIT_EXCEEDED" || status === 429) {
    const retryAfterSeconds = retryAfterSecondsOf(response)
    return {
      kind: "limited",
      ...base,
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
      ...(fields.retryAfterMs === undefined ? {} : { retryAfterMs: fields.retryAfterMs }),
    }
  }
  if (status === 400) return { kind: "invalid", ...base }
  if (status >= 500) {
    const retryAfterSeconds = retryAfterSecondsOf(response)
    return {
      kind: "failed",
      ...base,
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
      ...(fields.retryAfterMs === undefined ? {} : { retryAfterMs: fields.retryAfterMs }),
    }
  }
  if (response.truncated) return { kind: "too-large", ...base, limit: maxBytes }
  return { kind: "unreadable", status }
}

export function failureFromResponse(
  response: CredentialResponse,
  maxBytes = MAX_ANSWER_BYTES,
): MatrixFailure | undefined {
  if (response.status >= 200 && response.status < 300) {
    if (response.truncated) return { kind: "too-large", limit: maxBytes }
    return undefined
  }
  return failureOf(response, maxBytes)
}

export function answerOf(path: string, response: CredentialResponse, maxBytes: number): unknown {
  const failure = failureFromResponse(response, maxBytes)
  if (failure !== undefined) throw new MatrixError(failure)
  const value = parseJson(response.body)
  if (!isRecord(value)) {
    throw new MatrixError({
      kind: "unexpected",
      path,
      problem: value === undefined ? "it is not JSON" : "it is not an object",
    })
  }
  return value
}

function requestOf(request: MatrixRequest): CredentialRequest {
  return {
    method: request.method,
    path: request.path,
    ...(request.query === undefined ? {} : { query: request.query }),
    headers: { accept: "application/json", ...(request.headers ?? {}) },
    ...(request.body === undefined ? {} : { body: request.body }),
    maxResponseBytes: request.maxResponseBytes ?? MAX_ANSWER_BYTES,
    timeoutMs: request.timeoutMs ?? CALL_TIMEOUT_MS,
    signal: request.signal,
  }
}

export function createMatrixApi(http: CredentialHttp): MatrixApi {
  return {
    async call(request) {
      const response = await http.request(requestOf(request))
      return answerOf(request.path, response, request.maxResponseBytes ?? MAX_ANSWER_BYTES)
    },
    async raw(request) {
      return http.request(requestOf(request))
    },
  }
}
