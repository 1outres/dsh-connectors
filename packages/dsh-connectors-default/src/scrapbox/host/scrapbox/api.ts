import type {
  ConnectorJson,
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import { ScrapboxError, type ScrapboxFailure } from "./failure"

const MAX_ANSWER_BYTES = 32 * 1024 * 1024
const CALL_TIMEOUT_MS = 30_000
const MAX_EDIT_BODY_BYTES = 102_400
const MAX_REDIRECTS = 3

export interface ScrapboxRequest {
  readonly method: "GET" | "POST"
  readonly path: string
  readonly query?: Readonly<Record<string, string>>
  readonly body?: ConnectorJson
  readonly signal: AbortSignal
}

export interface ScrapboxApi {
  call(request: ScrapboxRequest): Promise<unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const retryAfterOf = (headers: Readonly<Record<string, string>>): number | undefined => {
  const value = headers["retry-after"]
  return value !== undefined && /^\d+$/.test(value.trim()) ? Number(value.trim()) : undefined
}

const failureOf = (
  response: CredentialResponse,
  text: string,
  answer: unknown,
): ScrapboxFailure => {
  const { status } = response
  const record = isRecord(answer) ? answer : undefined
  const code = stringOf(record?.error) ?? stringOf(record?.name)
  const message = stringOf(record?.message) ?? stringOf(record?.error) ?? text.slice(0, 500).trim()
  if (status === 401) return { kind: "unauthorized", status, code, message }
  if (status === 403) return { kind: "forbidden", status, code, message }
  if (status === 404) return { kind: "not-found", status, code, message }
  if (status === 409) {
    if (code === "NotFastForward") return { kind: "not-fast-forward", status, message }
    if (code === "DuplicateTitle") return { kind: "duplicate-title", status, message }
  }
  if (status === 422) return { kind: "invalid-changes", status, message }
  if (
    status === 413 ||
    (status === 400 && text.toLowerCase().includes("request entity too large"))
  ) {
    return { kind: "too-large", status, message }
  }
  const retryAfterSeconds = retryAfterOf(response.headers)
  if (status === 429) return { kind: "limited", status, retryAfterSeconds, message }
  return { kind: "failed", status, code, message, retryAfterSeconds }
}

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

interface Redirect {
  readonly path: string
  readonly query: Readonly<Record<string, string>>
}

const redirectOf = (
  server: string,
  location: string | undefined,
  path: string,
  query: Readonly<Record<string, string>>,
): Redirect | undefined => {
  if (location === undefined || location === "") return undefined
  const base = new URL(server)
  const basePath = base.pathname.replace(/\/+$/, "")
  let current: URL
  let target: URL
  try {
    current = new URL(`${server}${path}`)
    for (const [key, value] of Object.entries(query)) current.searchParams.set(key, value)
    target = new URL(location, current)
  } catch {
    return undefined
  }
  if (target.origin !== base.origin) return undefined
  if (
    basePath !== "" &&
    target.pathname !== basePath &&
    !target.pathname.startsWith(`${basePath}/`)
  ) {
    return undefined
  }
  const next = basePath === "" ? target.pathname : target.pathname.slice(basePath.length)
  return {
    path: next === "" ? "/" : next,
    query: Object.fromEntries(target.searchParams),
  }
}

const bodyTooLarge = (body: ConnectorJson): { readonly bytes: number } | undefined => {
  const bytes = new TextEncoder().encode(JSON.stringify(body)).byteLength
  return bytes > MAX_EDIT_BODY_BYTES ? { bytes } : undefined
}

export function createScrapboxApi(http: CredentialHttp, server: string): ScrapboxApi {
  const send = (
    method: "GET" | "POST",
    path: string,
    query: Readonly<Record<string, string>> | undefined,
    body: ConnectorJson | undefined,
    signal: AbortSignal,
  ): Promise<CredentialResponse> => {
    const request: CredentialRequest = {
      method,
      path,
      ...(query === undefined ? {} : { query }),
      headers: { accept: "application/json" },
      ...(body === undefined ? {} : { body: { kind: "json", value: body } }),
      maxResponseBytes: MAX_ANSWER_BYTES,
      timeoutMs: CALL_TIMEOUT_MS,
      signal,
    }
    return http.request(request)
  }

  const callWith = async (request: ScrapboxRequest, redirects: number): Promise<unknown> => {
    if (request.body !== undefined) {
      const large = bodyTooLarge(request.body)
      if (large !== undefined) {
        throw new ScrapboxError({
          kind: "request-too-large",
          bytes: large.bytes,
          limit: MAX_EDIT_BODY_BYTES,
        })
      }
    }
    let response: CredentialResponse
    try {
      response = await send(
        request.method,
        request.path,
        request.query,
        request.body,
        request.signal,
      )
    } catch (error) {
      throw new ScrapboxError({ kind: "network", message: messageOf(error) })
    }
    if (response.status >= 300 && response.status < 400) {
      const target =
        request.method === "GET" && redirects > 0
          ? redirectOf(server, response.headers.location, request.path, request.query ?? {})
          : undefined
      if (target === undefined) {
        throw new ScrapboxError({
          kind: "redirected",
          status: response.status,
          location: response.headers.location,
        })
      }
      return callWith(
        {
          method: "GET",
          path: target.path,
          query: target.query,
          signal: request.signal,
        },
        redirects - 1,
      )
    }
    if (response.truncated) {
      throw new ScrapboxError({ kind: "too-large-response", limit: MAX_ANSWER_BYTES })
    }
    const text = new TextDecoder().decode(response.body)
    if (response.status < 200 || response.status >= 300) {
      throw new ScrapboxError(failureOf(response, text, jsonOf(text)))
    }
    const answer = jsonOf(text)
    if (answer === undefined) {
      throw new ScrapboxError({ kind: "unreadable", status: response.status })
    }
    return answer
  }

  return {
    call: (request) => callWith(request, MAX_REDIRECTS),
  }
}

export { MAX_ANSWER_BYTES, MAX_EDIT_BODY_BYTES }
