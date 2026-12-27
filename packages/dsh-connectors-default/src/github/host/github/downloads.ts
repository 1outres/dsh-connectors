export interface GitHubDownloadInit {
  readonly method: "GET"
  readonly headers: Readonly<Record<string, string>>
  readonly redirect: "follow"
  readonly signal: AbortSignal
}

export interface GitHubDownloadResponse {
  readonly status: number
  readonly headers: { get(name: string): string | null }
  readonly body: ReadableStream<Uint8Array> | null
  text(): Promise<string>
}

export type GitHubDownloadFetch = (
  url: string,
  init: GitHubDownloadInit,
) => Promise<GitHubDownloadResponse>

export interface GitHubLogs {
  fetch(location: string, maxBytes: number, signal: AbortSignal): Promise<Uint8Array>
}

export interface GitHubLogsDeps {
  readonly fetch: GitHubDownloadFetch
  deadline(ms: number): AbortSignal
}

export const LOGS_TIMEOUT_MS = 60_000

const MAX_SHOWN_ANSWER = 300

function tooLarge(maxBytes: number): Error {
  return new Error(`the job log is larger than ${maxBytes} bytes`)
}

async function bytesOf(response: GitHubDownloadResponse, maxBytes: number): Promise<Uint8Array> {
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

export function createGitHubLogs(deps: GitHubLogsDeps): GitHubLogs {
  return {
    async fetch(location, maxBytes, signal) {
      let url: URL
      try {
        url = new URL(location)
      } catch {
        throw new Error("GitHub sent the job log to an address that is not a URL")
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("GitHub sent the job log to an address that is not HTTP")
      }
      const timeout = deps.deadline(LOGS_TIMEOUT_MS)
      let response: GitHubDownloadResponse
      try {
        response = await deps.fetch(url.href, {
          method: "GET",
          headers: {},
          redirect: "follow",
          signal: AbortSignal.any([signal, timeout]),
        })
      } catch (error) {
        if (timeout.aborted) {
          throw new Error(`the job log download did not finish within ${LOGS_TIMEOUT_MS} ms`)
        }
        throw new Error(
          `the job log download failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
      if (response.status < 200 || response.status >= 300) {
        const answer = (await response.text()).slice(0, MAX_SHOWN_ANSWER).trim()
        throw new Error(
          `the job log download failed with HTTP ${response.status}${answer === "" ? "" : `: ${answer}`}`,
        )
      }
      return bytesOf(response, maxBytes)
    },
  }
}
