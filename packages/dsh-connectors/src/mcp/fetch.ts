import type { McpHttpRequest, McpHttpResponse, McpHttpSender } from "./http"

export interface McpFetchInit {
  readonly method: string
  readonly headers: Record<string, string>
  readonly body?: Uint8Array<ArrayBuffer>
  readonly redirect: "manual"
  readonly signal: AbortSignal
}

export interface McpFetchResponse {
  readonly status: number
  readonly headers: { forEach(callback: (value: string, name: string) => void): void }
  readonly body: ReadableStream<Uint8Array> | null
}

export type McpFetch = (url: string, init: McpFetchInit) => Promise<McpFetchResponse>

export interface McpFetchSenderOptions {
  readonly fetch: McpFetch
  readonly url: string
  readonly headers?: Readonly<Record<string, string>>
  readonly maxResponseBytes: number
  readonly deadline: (ms: number) => AbortSignal
}

async function bodyBytes(
  stream: ReadableStream<Uint8Array> | null,
  max: number,
): Promise<Uint8Array> {
  if (stream === null) return new Uint8Array(0)
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw new Error(`the MCP server answered with a body longer than ${max} bytes`)
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.byteLength
  }
  return bytes
}

export function createMcpFetchSender(options: McpFetchSenderOptions): McpHttpSender {
  return {
    async send(request: McpHttpRequest): Promise<McpHttpResponse> {
      const signal = AbortSignal.any([request.signal, options.deadline(request.timeoutMs)])
      const response = await options.fetch(options.url, {
        method: request.method,
        headers: { ...options.headers, ...request.headers },
        ...(request.body === undefined
          ? {}
          : { body: new Uint8Array(request.body) as Uint8Array<ArrayBuffer> }),
        redirect: "manual",
        signal,
      })
      const headers: Record<string, string> = {}
      response.headers.forEach((value, name) => {
        headers[name.toLowerCase()] = value
      })
      const body = await bodyBytes(response.body, options.maxResponseBytes)
      return { status: response.status, headers, body }
    },
  }
}
