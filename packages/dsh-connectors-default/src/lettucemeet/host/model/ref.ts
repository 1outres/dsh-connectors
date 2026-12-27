const POLL_ID = /^[A-Za-z0-9_-]{1,128}$/

const POLL_HOSTS = new Set(["lettucemeet.com", "www.lettucemeet.com"])

export interface PollRef {
  readonly id: string
  readonly url: string
}

export function pollUrl(id: string): string {
  return `https://lettucemeet.com/l/${id}`
}

export function pollRefOf(value: string): PollRef {
  const text = value.trim()
  if (text === "") throw new Error("the poll URL or id is empty")
  let pathname = `/l/${text}`
  if (/^https?:\/\//iu.test(text) || text.includes("/") || text.toLowerCase().startsWith("www.")) {
    let url: URL
    try {
      url = new URL(/^https?:\/\//iu.test(text) ? text : `https://${text}`)
    } catch {
      throw new Error("the poll URL is not a URL")
    }
    if (!POLL_HOSTS.has(url.hostname.toLowerCase())) {
      throw new Error("the poll URL is not a lettucemeet.com URL")
    }
    pathname = url.pathname
  }
  const match = /^\/l\/([^/]+)(?:\/edit)?\/?$/u.exec(pathname)
  if (match === null) {
    throw new Error("the poll URL must look like https://lettucemeet.com/l/<id>")
  }
  let id: string
  try {
    id = decodeURIComponent(match[1] ?? "")
  } catch {
    throw new Error("the poll id is not valid")
  }
  if (!POLL_ID.test(id)) throw new Error("the poll id is not valid")
  return { id, url: pollUrl(id) }
}
