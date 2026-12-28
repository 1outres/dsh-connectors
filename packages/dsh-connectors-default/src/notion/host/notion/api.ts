import type {
  ConnectorJson,
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import { ErrorAnswerSchema } from "./answers"
import { NotionError, type NotionFailure } from "./failure"

export const NOTION_VERSION = "2026-12-01"
export const NOTION_ORIGIN = "https://api.notion.com"
export const MAX_ANSWER_BYTES = 32 * 1024 * 1024
export const CALL_TIMEOUT_MS = 60_000

export type NotionHttpMethod = "GET" | "POST" | "PATCH" | "DELETE"

export interface NotionRequest {
  readonly query?: Readonly<Record<string, string | readonly string[]>>
  readonly body?: ConnectorJson
}

export type NotionTarget = string | readonly string[]

export interface NotionApi {
  request(
    method: NotionHttpMethod,
    target: NotionTarget,
    request: NotionRequest,
    signal: AbortSignal,
  ): Promise<unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function jsonOf(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    return undefined
  }
}

function integerOf(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return Number(value.trim())
  return undefined
}

function retryAfterOf(
  headers: Readonly<Record<string, string>>,
  additional: Record<string, unknown> | undefined,
): number | undefined {
  return integerOf(headers["retry-after"]) ?? integerOf(additional?.retry_after)
}

function errorFailure(response: CredentialResponse, answer: unknown): NotionFailure {
  const parsed = ErrorAnswerSchema.safeParse(answer)
  const code = parsed.success ? (parsed.data.code ?? "unknown") : "unknown"
  const message = parsed.success
    ? parsed.data.message
    : `Notion returned HTTP ${response.status} without a readable error.`
  const requestId = parsed.success ? parsed.data.request_id : undefined
  const additional = parsed.success ? parsed.data.additional_data : undefined
  const base = {
    status: response.status,
    code,
    message,
    ...(requestId === undefined ? {} : { requestId }),
  }
  switch (response.status) {
    case 401:
      return { kind: "rejected", ...base }
    case 403:
      return { kind: "denied", ...base }
    case 404:
      return { kind: "not-found", ...base }
    case 400:
      return { kind: "invalid", ...base }
    case 406:
      return { kind: "row-limit", ...base }
    case 409:
      return { kind: "conflict", ...base }
    case 429:
    case 529: {
      const reason = additional?.rate_limit_reason
      return {
        kind: "limited",
        ...base,
        retryAfterSeconds: retryAfterOf(response.headers, additional),
        reason: typeof reason === "string" ? reason : undefined,
      }
    }
    case 500:
    case 502:
    case 503:
    case 504: {
      const guidance = additional?.retry_guidance
      return {
        kind: "unavailable",
        ...base,
        retryAfterSeconds: retryAfterOf(response.headers, additional),
        retryGuidance: Array.isArray(guidance)
          ? guidance.filter((item): item is string => typeof item === "string")
          : undefined,
      }
    }
    default:
      return { kind: "failed", ...base }
  }
}

export function replyOf(method: NotionHttpMethod, response: CredentialResponse): unknown {
  if (response.truncated) throw new NotionError({ kind: "too-large", limit: MAX_ANSWER_BYTES })
  const answer = jsonOf(response.body)
  if (response.status < 200 || response.status >= 300) {
    throw new NotionError(errorFailure(response, answer))
  }
  if (!isRecord(answer)) {
    throw new NotionError({ kind: "unexpected", method, problem: "it is not a JSON object" })
  }
  return answer
}

export function createNotionApi(http: CredentialHttp): NotionApi {
  return {
    async request(method, target, request, signal) {
      const credential: CredentialRequest = {
        method,
        ...(typeof target === "string" ? { path: target } : { segments: target }),
        headers: { accept: "application/json", "Notion-Version": NOTION_VERSION },
        ...(request.query === undefined ? {} : { query: request.query }),
        ...(request.body === undefined ? {} : { body: { kind: "json", value: request.body } }),
        maxResponseBytes: MAX_ANSWER_BYTES,
        timeoutMs: CALL_TIMEOUT_MS,
        signal,
      }
      return replyOf(method, await http.request(credential))
    },
  }
}
