import {
  CREDENTIAL_METHODS,
  type CredentialAuthorization,
  type CredentialBody,
  type CredentialHttp,
  type CredentialHttpScheme,
  type CredentialRequest,
  type CredentialResponse,
  MAX_CREDENTIAL_QUERY_VALUES,
  MAX_CREDENTIAL_RESPONSE_BYTES,
  MAX_CREDENTIAL_TIMEOUT_MS,
} from "../../contract/providers"
import { CONTROL_CHARACTER, HEADER_NAME, PRINTABLE_ASCII } from "../../shared/accounts-fields"
import type { SecretBytes } from "../../shared/secret-bytes"
import { messageOf } from "./texts"

export interface CredentialFetchInit {
  readonly method: string
  readonly headers: Record<string, string>
  readonly body?: Uint8Array<ArrayBuffer>
  readonly redirect: "manual"
  readonly signal: AbortSignal
}

export interface CredentialFetchResponse {
  readonly status: number
  readonly headers: { forEach(callback: (value: string, name: string) => void): void }
  readonly body: ReadableStream<Uint8Array> | null
}

export type CredentialFetch = (
  url: string,
  init: CredentialFetchInit,
) => Promise<CredentialFetchResponse>

export type CredentialRejection =
  { readonly kind: "verify" } | { readonly kind: "open"; refuse(status: number): Promise<void> }

export interface CredentialSender {
  readonly http: CredentialHttp
  close(): void
}

export interface CredentialHttpOptions {
  readonly server: string
  readonly scheme: CredentialHttpScheme
  readonly secret: SecretBytes
  readonly fetch: CredentialFetch
  deadline(ms: number): AbortSignal
  readonly rejection: CredentialRejection
  warn(message: string): void
}

const KEPT_HEADERS = ["authorization", "cookie", "host"]
const RELEASED = "this connection was released"

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isTextList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string")

function pathOf(path: unknown): string {
  if (typeof path !== "string") throw new Error("the path must be text")
  if (path === "") return ""
  const segments = path.toLowerCase().replaceAll("%2f", "/").split("/").slice(1)
  if (
    !path.startsWith("/") ||
    path.includes("//") ||
    path.includes("\\") ||
    path.toLowerCase().includes("%5c") ||
    path.includes("?") ||
    path.includes("#") ||
    CONTROL_CHARACTER.test(path) ||
    segments.some((segment) => {
      const plain = segment.replaceAll("%2e", ".")
      return plain === "." || plain === ".."
    })
  ) {
    throw new Error(`the path ${JSON.stringify(path)} is not a plain path below the server`)
  }
  return path
}

function withQuery(url: URL, query: unknown): URL {
  if (query === undefined) return url
  if (!isRecord(query)) throw new Error("the query must be an object")
  for (const [key, value] of Object.entries(query)) {
    const values = typeof value === "string" ? [value] : isTextList(value) ? value : undefined
    if (values === undefined) {
      throw new Error(`the query value of "${key}" must be text or a list of text`)
    }
    if (values.length === 0) {
      throw new Error(`the query value of "${key}" must not be an empty list`)
    }
    if (values.length > MAX_CREDENTIAL_QUERY_VALUES) {
      throw new Error(
        `the query value of "${key}" must have at most ${MAX_CREDENTIAL_QUERY_VALUES} values`,
      )
    }
    for (const item of values) url.searchParams.append(key, item)
  }
  return url
}

function segmentsOf(segments: unknown, base: URL): string {
  if (!isTextList(segments)) throw new Error("the segments must be a list of text")
  if (segments.length === 0) throw new Error("the segments must not be empty")
  const root = base.pathname === "/"
  const encoded = segments.map((segment) => {
    if (segment === "") throw new Error("a segment must not be empty")
    if (segment === "." || segment === "..") throw new Error("a segment must not be . or ..")
    if (segment.includes("\\") && !root) {
      throw new Error("a segment with a backslash is only allowed below the server root")
    }
    return encodeURIComponent(segment)
  })
  return `/${encoded.join("/")}`
}

function limitOf(value: unknown, what: string, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`${what} must be a whole number from 1 to ${max}`)
  }
  return value
}

function bodyOf(body: CredentialBody): {
  readonly bytes: Uint8Array<ArrayBuffer>
  readonly type: string
} {
  if (!isRecord(body)) throw new Error("the body is not json or bytes")
  switch (body.kind) {
    case "json": {
      const text = JSON.stringify(body.value)
      if (typeof text !== "string") throw new Error("the JSON body is not JSON")
      return { bytes: new TextEncoder().encode(text), type: "application/json" }
    }
    case "bytes":
      if (!(body.data instanceof Uint8Array)) throw new Error("the bytes body is not a Uint8Array")
      if (typeof body.type !== "string" || body.type === "" || CONTROL_CHARACTER.test(body.type)) {
        throw new Error("the bytes body has no media type")
      }
      return { bytes: new Uint8Array(body.data), type: body.type }
    default:
      throw new Error("the body is not json or bytes")
  }
}

async function bodyBytes(
  stream: ReadableStream<Uint8Array> | null,
  max: number,
): Promise<{ readonly body: Uint8Array; readonly truncated: boolean }> {
  if (stream === null) return { body: new Uint8Array(0), truncated: false }
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  let truncated = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (size + value.byteLength > max) {
      chunks.push(value.subarray(0, max - size))
      size = max
      truncated = true
      await reader.cancel()
      break
    }
    chunks.push(value)
    size += value.byteLength
  }
  const body = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    body.set(chunk, at)
    at += chunk.byteLength
  }
  return { body, truncated }
}

function keyHeaderOf(authorization: CredentialAuthorization): string {
  switch (authorization.kind) {
    case "bearer":
      return "authorization"
    case "header":
      return authorization.name
  }
}

export function createCredentialHttp(options: CredentialHttpOptions): CredentialSender {
  try {
    return senderOf(options)
  } catch (error) {
    options.secret.wipe()
    throw error
  }
}

function senderOf(options: CredentialHttpOptions): CredentialSender {
  const { scheme, secret } = options
  const base = new URL(options.server)
  const below = `${base.pathname.replace(/\/$/, "")}/`
  const keyHeader = keyHeaderOf(scheme.authorization)
  const kept = new Set([...KEPT_HEADERS, keyHeader.toLowerCase()])
  const released = new AbortController()

  const headersOf = (input: unknown, body: boolean): Record<string, string> => {
    if (input === undefined) return {}
    if (!isRecord(input)) throw new Error("the headers must be an object")
    const headers: Record<string, string> = {}
    for (const [name, value] of Object.entries(input)) {
      if (!HEADER_NAME.test(name)) throw new Error(`"${name}" is not a header name`)
      const lower = name.toLowerCase()
      if (kept.has(lower)) throw new Error(`the header "${name}" is set by connector-hub`)
      if (Object.hasOwn(headers, lower)) throw new Error(`the header "${name}" is given twice`)
      if (body && lower === "content-type") {
        throw new Error(`the header "${name}" comes from the body`)
      }
      if (typeof value !== "string" || CONTROL_CHARACTER.test(value)) {
        throw new Error(`the header "${name}" must be text on one line`)
      }
      headers[lower] = value
    }
    return headers
  }

  const urlOf = (input: CredentialRequest): URL => {
    if (input.segments !== undefined) {
      if (input.path !== undefined) {
        throw new Error("the request must give exactly one of path and segments")
      }
      const url = new URL(options.server)
      const path = segmentsOf(input.segments, base)
      url.pathname = `${base.pathname.replace(/\/$/, "")}${path}`
      return withQuery(url, input.query)
    }
    if (input.path === undefined) {
      throw new Error("the request must give exactly one of path and segments")
    }
    const path = pathOf(input.path)
    const url = new URL(path === "" ? options.server : `${options.server}${path}`)
    const belowBase = path === "" ? url.pathname === base.pathname : url.pathname.startsWith(below)
    if (url.origin !== base.origin || !belowBase) {
      throw new Error(`the path ${JSON.stringify(path)} is not a plain path below the server`)
    }
    return withQuery(url, input.query)
  }

  const authorization = async (): Promise<string> => {
    const decoder = new TextDecoder()
    const key = await secret.copy().use((bytes) => decoder.decode(bytes))
    if (!PRINTABLE_ASCII.test(key)) throw new Error("the stored key cannot be sent in a header")
    switch (scheme.authorization.kind) {
      case "bearer":
        return `Bearer ${key}`
      case "header":
        return key
    }
  }

  const refused = async (status: number) => {
    const { rejection } = options
    switch (rejection.kind) {
      case "verify":
        return
      case "open":
        if (!scheme.rejected.includes(status)) return
        await rejection.refuse(status).catch((error: unknown) => {
          options.warn(
            `connector-hub: could not save that the key was refused: ${messageOf(error)}`,
          )
        })
    }
  }

  const request = async (input: CredentialRequest): Promise<CredentialResponse> => {
    if (released.signal.aborted) throw new Error(RELEASED)
    if (!isRecord(input)) throw new Error("the request must be an object")
    if (!CREDENTIAL_METHODS.includes(input.method)) {
      throw new Error(`the method is not one of ${CREDENTIAL_METHODS.join(", ")}`)
    }
    const maxBytes = limitOf(
      input.maxResponseBytes,
      "maxResponseBytes",
      MAX_CREDENTIAL_RESPONSE_BYTES,
    )
    const timeoutMs = limitOf(input.timeoutMs, "timeoutMs", MAX_CREDENTIAL_TIMEOUT_MS)
    if (!(input.signal instanceof AbortSignal)) throw new Error("signal must be an AbortSignal")
    if (input.body !== undefined && input.method === "GET") {
      throw new Error("a GET request has no body")
    }
    const body = input.body === undefined ? undefined : bodyOf(input.body)
    const headers = headersOf(input.headers, body !== undefined)
    const url = urlOf(input)
    if (body !== undefined) headers["content-type"] = body.type
    headers[keyHeader.toLowerCase()] = await authorization()
    const timeout = options.deadline(timeoutMs)
    const signal = AbortSignal.any([input.signal, timeout, released.signal])
    let answer: CredentialResponse
    try {
      const response = await options.fetch(url.href, {
        method: input.method,
        headers,
        ...(body === undefined ? {} : { body: body.bytes }),
        redirect: "manual",
        signal,
      })
      const answered: Record<string, string> = {}
      response.headers.forEach((value, name) => {
        answered[name.toLowerCase()] = value
      })
      const read = await bodyBytes(response.body, maxBytes)
      answer = { status: response.status, headers: answered, ...read }
    } catch (error) {
      if (released.signal.aborted) throw new Error(RELEASED)
      if (timeout.aborted) throw new Error(`${base.host} did not answer within ${timeoutMs} ms`)
      if (input.signal.aborted) throw new Error(`the request to ${base.host} was stopped`)
      const cause = error instanceof Error && error.cause !== undefined ? error.cause : error
      throw new Error(`the request to ${base.host} failed: ${messageOf(cause)}`)
    }
    await refused(answer.status)
    return answer
  }

  return {
    http: { request },
    close() {
      released.abort()
      secret.wipe()
    },
  }
}
