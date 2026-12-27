import type { Mxc } from "../model/ids"
import { failureFromResponse, type MatrixApi, MEDIA_TIMEOUT_MS } from "./api"
import { MatrixError } from "./failure"

export interface DownloadInit {
  readonly method: "GET"
  readonly headers: Readonly<Record<string, string>>
  readonly redirect: "follow"
  readonly signal: AbortSignal
}

export interface DownloadResponse {
  readonly status: number
  readonly headers: { get(name: string): string | null }
  readonly body: ReadableStream<Uint8Array> | null
  text(): Promise<string>
}

export type DownloadFetch = (url: string, init: DownloadInit) => Promise<DownloadResponse>

export interface MediaFile {
  readonly data: Uint8Array
  readonly contentType: string
}

export interface Downloads {
  download(mxc: Mxc, maxBytes: number, signal: AbortSignal): Promise<MediaFile>
}

export interface DownloadsDeps {
  readonly api: MatrixApi
  readonly server: string
  readonly fetch: DownloadFetch
  deadline(ms: number): AbortSignal
}

const UNKNOWN_TYPE = "application/octet-stream"
const MAX_SHOWN_ANSWER = 300

const tooLarge = (maxBytes: number): Error =>
  new Error(`the file is larger than ${maxBytes} bytes, so it was not saved`)

async function bytesOf(response: DownloadResponse, maxBytes: number): Promise<Uint8Array> {
  const given = Number(response.headers.get("content-length") ?? "")
  if (Number.isSafeInteger(given) && given > maxBytes) {
    await response.body?.cancel()
    throw tooLarge(maxBytes)
  }
  if (response.body === null) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw tooLarge(maxBytes)
    }
    chunks.push(value)
  }
  const data = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    data.set(chunk, at)
    at += chunk.byteLength
  }
  return data
}

function followable(location: string, base: string): URL {
  const url = new URL(location, base)
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`the download was sent to ${url.protocol}${url.hostname}, which is not allowed`)
  }
  return url
}

export function createDownloads(deps: DownloadsDeps): Downloads {
  return {
    async download(mxc, maxBytes, signal) {
      const path = `/_matrix/client/v1/media/download/${encodeURIComponent(mxc.serverName)}/${encodeURIComponent(mxc.mediaId)}`
      const response = await deps.api.raw({
        method: "GET",
        path,
        headers: { accept: "*/*" },
        maxResponseBytes: maxBytes,
        timeoutMs: MEDIA_TIMEOUT_MS,
        signal,
      })
      if (response.status === 307 || response.status === 308) {
        const location = response.headers.location
        if (location === undefined) {
          throw new Error("the homeserver sent the download to no address")
        }
        const url = followable(location, deps.server)
        const timeout = deps.deadline(MEDIA_TIMEOUT_MS)
        let answer: DownloadResponse
        try {
          answer = await deps.fetch(url.href, {
            method: "GET",
            headers: {},
            redirect: "follow",
            signal: AbortSignal.any([signal, timeout]),
          })
        } catch (error) {
          if (timeout.aborted) {
            throw new Error(
              `the download from ${url.host} did not finish within ${MEDIA_TIMEOUT_MS} ms`,
            )
          }
          throw new Error(
            `the download from ${url.host} failed: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
        if (answer.status < 200 || answer.status >= 300) {
          const text = (await answer.text()).slice(0, MAX_SHOWN_ANSWER).trim()
          throw new Error(
            `the download from ${url.host} failed with HTTP ${answer.status}${text === "" ? "" : `: ${text}`}`,
          )
        }
        return {
          data: await bytesOf(answer, maxBytes),
          contentType: answer.headers.get("content-type") ?? UNKNOWN_TYPE,
        }
      }
      if (response.status >= 200 && response.status < 300) {
        if (response.truncated) throw tooLarge(maxBytes)
        return {
          data: response.body,
          contentType: response.headers["content-type"] ?? UNKNOWN_TYPE,
        }
      }
      const failure = failureFromResponse(response, maxBytes)
      if (failure !== undefined) throw new MatrixError(failure)
      throw new Error(`the homeserver answered HTTP ${response.status}`)
    },
  }
}
