import type {
  ConnectorJson,
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import { MattermostError, type MattermostFailure } from "./failure"

export const MAX_ANSWER_BYTES = 32 * 1024 * 1024
export const CALL_TIMEOUT_MS = 30_000
export const TRANSFER_TIMEOUT_MS = 120_000

export type MattermostQuery = Readonly<Record<string, string>>

export type MattermostBody =
  | { readonly kind: "json"; readonly value: ConnectorJson }
  | { readonly kind: "bytes"; readonly type: string; readonly data: Uint8Array }

export interface MattermostRequest {
  readonly method: "GET" | "POST" | "PUT" | "DELETE"
  readonly path: string
  readonly query?: MattermostQuery
  readonly body?: MattermostBody
  readonly timeoutMs?: number
  readonly maxResponseBytes?: number
}

export type MattermostAnswer =
  | {
      readonly kind: "answer"
      readonly value: unknown
      readonly headers: Readonly<Record<string, string>>
    }
  | { readonly kind: "empty"; readonly headers: Readonly<Record<string, string>> }

export interface MattermostDownload {
  readonly body: Uint8Array
  readonly truncated: boolean
  readonly contentType: string | undefined
}

export interface MattermostApi {
  raw(request: MattermostRequest, signal: AbortSignal): Promise<CredentialResponse>
  call(request: MattermostRequest, signal: AbortSignal): Promise<MattermostAnswer>
  download(path: string, maxBytes: number, signal: AbortSignal): Promise<MattermostDownload>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export function jsonOf(body: Uint8Array): unknown {
  if (body.byteLength === 0) return undefined
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    return undefined
  }
}

function messagesOf(value: unknown): readonly string[] {
  if (!isRecord(value)) return []
  if (typeof value.message === "string" && value.message !== "") return [value.message]
  if (typeof value.id === "string" && value.id !== "") return [value.id]
  return []
}

function messageOf(value: unknown): string | undefined {
  return messagesOf(value)[0]
}

function retryAfterOf(headers: Readonly<Record<string, string>>): number | undefined {
  const value = headers["retry-after"]
  return value !== undefined && /^\d+$/.test(value.trim()) ? Number(value.trim()) : undefined
}

function errorOf(response: CredentialResponse, value: unknown): MattermostFailure {
  const { status } = response
  const messages = messagesOf(value)
  switch (status) {
    case 400:
    case 422:
      return { kind: "invalid", status, messages }
    case 403:
      return {
        kind: "forbidden",
        status,
        ...(messageOf(value) === undefined ? {} : { message: messageOf(value) }),
      }
    case 404:
      return { kind: "not-found", status }
    case 409:
      return {
        kind: "conflict",
        status,
        ...(messageOf(value) === undefined ? {} : { message: messageOf(value) }),
      }
    case 413:
      return {
        kind: "too-large",
        status,
        ...(messageOf(value) === undefined ? {} : { message: messageOf(value) }),
      }
    case 429:
    case 503:
      return {
        kind: "limited",
        status,
        retryAfterSeconds: retryAfterOf(response.headers),
        ...(messageOf(value) === undefined ? {} : { message: messageOf(value) }),
      }
  }
  if (status >= 500) return { kind: "failed", status, messages }
  return { kind: "failed", status, messages }
}

function statusFailure(response: CredentialResponse): MattermostFailure | undefined {
  const { status } = response
  if (status >= 300 && status < 400) {
    return { kind: "redirected", status, location: response.headers.location }
  }
  if (status === 401) return { kind: "rejected", status }
  return undefined
}

export function replyOf(path: string, response: CredentialResponse): MattermostAnswer {
  const failure = statusFailure(response)
  if (failure !== undefined) throw new MattermostError(failure)
  const { status, headers } = response
  if (status === 204 || (status >= 200 && status < 300 && response.body.byteLength === 0)) {
    return { kind: "empty", headers }
  }
  if (response.truncated) {
    throw new MattermostError({ kind: "too-large-response", limit: MAX_ANSWER_BYTES })
  }
  const value = jsonOf(response.body)
  if (status < 200 || status >= 300) {
    throw new MattermostError(errorOf(response, value))
  }
  if (value === undefined) {
    throw new MattermostError({ kind: "unexpected", path, problem: "it is not JSON" })
  }
  return { kind: "answer", value, headers }
}

function requestOf(request: MattermostRequest, signal: AbortSignal): CredentialRequest {
  return {
    method: request.method,
    path: request.path,
    headers: { accept: "application/json" },
    ...(request.query === undefined ? {} : { query: request.query }),
    ...(request.body === undefined ? {} : { body: request.body }),
    maxResponseBytes: request.maxResponseBytes ?? MAX_ANSWER_BYTES,
    timeoutMs: request.timeoutMs ?? CALL_TIMEOUT_MS,
    signal,
  }
}

function downloadOf(response: CredentialResponse): MattermostDownload {
  const failure = statusFailure(response)
  if (failure !== undefined) throw new MattermostError(failure)
  if (response.status < 200 || response.status >= 300) {
    throw new MattermostError(errorOf(response, jsonOf(response.body)))
  }
  return {
    body: response.body,
    truncated: response.truncated,
    contentType: response.headers["content-type"],
  }
}

export function createMattermostApi(http: CredentialHttp): MattermostApi {
  return {
    raw(request, signal) {
      return http.request(requestOf(request, signal))
    },
    async call(request, signal) {
      return replyOf(request.path, await http.request(requestOf(request, signal)))
    },
    async download(path, maxBytes, signal) {
      return downloadOf(
        await http.request({
          method: "GET",
          path,
          headers: { accept: "application/octet-stream" },
          maxResponseBytes: maxBytes,
          timeoutMs: TRANSFER_TIMEOUT_MS,
          signal,
        }),
      )
    },
  }
}
