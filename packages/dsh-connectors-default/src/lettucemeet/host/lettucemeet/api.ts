import type {
  ConnectorJson,
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import { AnswerEnvelopeSchema, GraphQLErrorSchema } from "./answers"
import { LettuceMeetError, type LettuceMeetFailure } from "./failure"

export const MAX_ANSWER_BYTES = 32 * 1024 * 1024
export const CALL_TIMEOUT_MS = 30_000

export interface LettuceMeetOperation {
  readonly query: string
  readonly operationName: string
  readonly variables?: ConnectorJson
}

export interface LettuceMeetApi {
  call(operation: LettuceMeetOperation, signal: AbortSignal): Promise<unknown>
}

function retryAfterOf(headers: Readonly<Record<string, string>>): number | undefined {
  const value = headers["retry-after"]
  return value !== undefined && /^\d+$/u.test(value.trim()) ? Number(value.trim()) : undefined
}

function jsonOf(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    return undefined
  }
}

function errorMessagesOf(value: unknown): readonly string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return []
  const errors = (value as { readonly errors?: unknown }).errors
  if (!Array.isArray(errors)) return []
  const messages: string[] = []
  for (const error of errors) {
    const parsed = GraphQLErrorSchema.safeParse(error)
    if (parsed.success) messages.push(parsed.data.message)
  }
  return messages
}

function failureOf(response: CredentialResponse, messages: readonly string[]): LettuceMeetFailure {
  const { status } = response
  if (status === 401) return { kind: "unauthenticated", status }
  if (status === 403) return { kind: "forbidden", status }
  if (status === 404) return { kind: "not-found", subject: "resource" }
  if (status === 429 || status === 503) {
    return {
      kind: "limited",
      status,
      retryAfterSeconds: retryAfterOf(response.headers),
    }
  }
  if (messages.some((message) => message.toLowerCase().includes("unauthenticated"))) {
    return { kind: "unauthenticated", status }
  }
  if (
    messages.length > 0 &&
    (status === 200 || status === 400 || status === 422 || status === 500)
  ) {
    return { kind: "invalid", status, messages }
  }
  if (status === 400 || status === 422 || status === 500) {
    return { kind: "busy", status }
  }
  if (status === 502 || status === 504) return { kind: "busy", status }
  if (status >= 500) return { kind: "busy", status }
  return { kind: "invalid", status, messages }
}

function requestOf(operation: LettuceMeetOperation, signal: AbortSignal): CredentialRequest {
  return {
    method: "POST",
    path: "/graphql",
    headers: { accept: "application/json" },
    body: {
      kind: "json",
      value: {
        query: operation.query,
        operationName: operation.operationName,
        ...(operation.variables === undefined ? {} : { variables: operation.variables }),
      } as ConnectorJson,
    },
    maxResponseBytes: MAX_ANSWER_BYTES,
    timeoutMs: CALL_TIMEOUT_MS,
    signal,
  }
}

export function createLettuceMeetApi(http: CredentialHttp): LettuceMeetApi {
  return {
    async call(operation, signal) {
      const response = await http.request(requestOf(operation, signal))
      if (response.status === 401 || response.status === 403 || response.status === 429) {
        throw new LettuceMeetError(failureOf(response, []))
      }
      if (response.truncated) {
        throw new LettuceMeetError({ kind: "too-large", limit: MAX_ANSWER_BYTES })
      }
      const value = jsonOf(response.body)
      if (value === undefined) {
        if (response.status === 503) {
          throw new LettuceMeetError({
            kind: "limited",
            status: 503,
            retryAfterSeconds: retryAfterOf(response.headers),
          })
        }
        if (response.status >= 500) {
          throw new LettuceMeetError({ kind: "busy", status: response.status })
        }
        if (response.status === 404) {
          throw new LettuceMeetError({ kind: "not-found", subject: "resource" })
        }
        if (response.status >= 400) {
          throw new LettuceMeetError({ kind: "invalid", status: response.status, messages: [] })
        }
        throw new LettuceMeetError({
          kind: "unexpected",
          path: operation.operationName,
          problem: "it is not JSON",
        })
      }
      const messages = errorMessagesOf(value)
      if (response.status >= 400) {
        throw new LettuceMeetError(failureOf(response, messages))
      }
      const parsed = AnswerEnvelopeSchema.safeParse(value)
      if (!parsed.success) {
        throw new LettuceMeetError({
          kind: "unexpected",
          path: operation.operationName,
          problem: "the answer is not a GraphQL answer",
        })
      }
      if (parsed.data.errors !== undefined && parsed.data.errors.length > 0) {
        const list = parsed.data.errors.map((error) => error.message)
        throw new LettuceMeetError(failureOf(response, list))
      }
      if (parsed.data.data === undefined || parsed.data.data === null) {
        throw new LettuceMeetError({
          kind: "unexpected",
          path: operation.operationName,
          problem: "it has no data",
        })
      }
      return parsed.data.data
    },
  }
}
