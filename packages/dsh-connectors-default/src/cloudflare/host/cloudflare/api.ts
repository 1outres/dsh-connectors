import type {
  CredentialBody,
  CredentialHttp,
  CredentialMethod,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import {
  type CloudflareApiError,
  type CloudflarePageInfo,
  EnvelopeSchema,
  PageInfoSchema,
  problemOf,
} from "./answers"
import { CloudflareError, type CloudflareFailure } from "./failure"

export const MAX_ANSWER_BYTES = 32 * 1024 * 1024
export const CALL_TIMEOUT_MS = 30_000
export const LONG_CALL_TIMEOUT_MS = 120_000

export interface CloudflareCall {
  readonly method: CredentialMethod
  readonly path: string
  readonly query?: Readonly<Record<string, string>>
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: CredentialBody
  readonly maxResponseBytes?: number
  readonly timeoutMs?: number
  readonly accept?: string
}

export interface CloudflareAnswer {
  readonly status: number
  readonly result: unknown
  readonly info?: CloudflarePageInfo
}

export interface CloudflareRaw {
  readonly body: Uint8Array
  readonly headers: Readonly<Record<string, string>>
  readonly truncated: boolean
}

export interface CloudflareApi {
  call(call: CloudflareCall, signal: AbortSignal): Promise<CloudflareAnswer>
  raw(call: CloudflareCall, signal: AbortSignal): Promise<CloudflareRaw>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function jsonOf(body: Uint8Array): unknown {
  if (body.byteLength === 0) return undefined
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    return undefined
  }
}

function retryAfterOf(headers: Readonly<Record<string, string>>): number | undefined {
  const value = headers["retry-after"]
  if (value === undefined || !/^\d+$/.test(value.trim())) return undefined
  return Number(value.trim())
}

function errorsOf(parsed: unknown): readonly CloudflareApiError[] {
  const envelope = EnvelopeSchema.safeParse(parsed)
  if (envelope.success) return envelope.data.errors
  if (isRecord(parsed)) {
    const raw = parsed.errors
    if (Array.isArray(raw)) {
      return raw.flatMap((item) => {
        if (!isRecord(item) || typeof item.code !== "number" || typeof item.message !== "string")
          return []
        return [{ code: item.code, message: item.message }]
      })
    }
  }
  return []
}

function statusFailure(
  status: number,
  headers: Readonly<Record<string, string>>,
  errors: readonly CloudflareApiError[],
): CloudflareFailure {
  if (status === 401) return { kind: "rejected", status, errors }
  if (status === 403) return { kind: "forbidden", status, errors }
  if (status === 404) return { kind: "not-found", status, errors }
  if (status === 409) return { kind: "conflict", status, errors }
  if (status === 429 || status === 503) {
    return {
      kind: "limited",
      status,
      errors,
      ...(retryAfterOf(headers) === undefined ? {} : { retryAfterSeconds: retryAfterOf(headers) }),
    }
  }
  if (status === 400 || status === 422) return { kind: "invalid", status, errors }
  if (status >= 500) return { kind: "server", status, errors }
  return { kind: "failed", status, errors }
}

function failureOfResponse(response: CredentialResponse, parsed: unknown): CloudflareFailure {
  if (response.status >= 300 && response.status < 400) {
    return {
      kind: "redirected",
      status: response.status,
      ...(response.headers.location === undefined ? {} : { location: response.headers.location }),
    }
  }
  return statusFailure(response.status, response.headers, errorsOf(parsed))
}

function infoOf(value: unknown, status: number, path: string): CloudflarePageInfo | undefined {
  if (value === undefined) return undefined
  const parsed = PageInfoSchema.safeParse(value)
  if (!parsed.success)
    throw new CloudflareError({
      kind: "unexpected",
      status,
      path,
      problem: problemOf(parsed.error, "result_info"),
    })
  return parsed.data
}

function requestOf(call: CloudflareCall, accept: string, signal: AbortSignal): CredentialRequest {
  const headers = { ...(call.headers ?? {}), accept: call.accept ?? accept }
  return {
    method: call.method,
    path: call.path,
    ...(call.query === undefined ? {} : { query: call.query }),
    headers,
    ...(call.body === undefined ? {} : { body: call.body }),
    maxResponseBytes: call.maxResponseBytes ?? MAX_ANSWER_BYTES,
    timeoutMs: call.timeoutMs ?? CALL_TIMEOUT_MS,
    signal,
  }
}

export function createCloudflareApi(http: CredentialHttp): CloudflareApi {
  return {
    async call(call, signal) {
      const response = await http.request(requestOf(call, "application/json", signal))
      const parsed = jsonOf(response.body)
      if (response.status < 200 || response.status >= 300) {
        throw new CloudflareError(failureOfResponse(response, parsed))
      }
      if (response.truncated) {
        throw new CloudflareError({
          kind: "too-large",
          limit: call.maxResponseBytes ?? MAX_ANSWER_BYTES,
        })
      }
      if (response.status === 204) return { status: response.status, result: undefined }
      if (!isRecord(parsed)) {
        throw new CloudflareError({
          kind: "unexpected",
          status: response.status,
          path: call.path,
          problem: "it is not a JSON object",
        })
      }
      const envelope = EnvelopeSchema.safeParse(parsed)
      if (!envelope.success) {
        throw new CloudflareError({
          kind: "unexpected",
          status: response.status,
          path: call.path,
          problem: problemOf(envelope.error),
        })
      }
      if (!envelope.data.success) {
        throw new CloudflareError({
          kind: "failed",
          status: response.status,
          errors: envelope.data.errors,
        })
      }
      const info = infoOf(envelope.data.result_info, response.status, call.path)
      return {
        status: response.status,
        result: envelope.data.result,
        ...(info === undefined ? {} : { info }),
      }
    },
    async raw(call, signal) {
      const response = await http.request(requestOf(call, "application/octet-stream", signal))
      if (response.status < 200 || response.status >= 300) {
        throw new CloudflareError(failureOfResponse(response, jsonOf(response.body)))
      }
      return { body: response.body, headers: response.headers, truncated: response.truncated }
    },
  }
}
