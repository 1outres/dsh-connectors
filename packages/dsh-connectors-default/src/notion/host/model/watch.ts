const COMPACT_ID = "[0-9a-fA-F]{32}"
const HYPHEN_ID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
const PAGE_ID = `(?:${COMPACT_ID}|${HYPHEN_ID})`
const NOTION_URL = `https://(?:(?:www\\.)?notion\\.so|[A-Za-z0-9-]+\\.notion\\.site)/(?:[^\\s,?#]*/)?(?:[^\\s,?#/]*-)?${PAGE_ID}/?(?:[?#][^\\s,]*)?`
const PAGE_TOKEN = `(?:${PAGE_ID}|${NOTION_URL})`

export const WATCHED_PAGES_PATTERN = `^${PAGE_TOKEN}(?:[\\s,]+${PAGE_TOKEN})*$`

const PAGE_ID_EXACT = new RegExp(`^(?:${COMPACT_ID}|${HYPHEN_ID})$`, "i")
const TRAILING_PAGE_ID = new RegExp(`(?:^|-)((${COMPACT_ID}|${HYPHEN_ID}))$`, "i")
const NOTION_HOST = /^(?:(?:www\.)?notion\.so|[a-z0-9-]+\.notion\.site)$/i
const SEPARATORS = /[\s,]+/

export function normalizePageId(value: string): string {
  const hex = value.replace(/-/g, "").toLowerCase()
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-")
}

export function pageIdOfUrl(value: string): string | undefined {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return undefined
  }
  if (url.protocol !== "https:") return undefined
  if (!NOTION_HOST.test(url.hostname)) return undefined
  const segment = url.pathname
    .split("/")
    .filter((part) => part !== "")
    .at(-1)
  if (segment === undefined) return undefined
  let decoded: string
  try {
    decoded = decodeURIComponent(segment)
  } catch {
    return undefined
  }
  const found = TRAILING_PAGE_ID.exec(decoded)
  const id = found?.[1]
  return id === undefined ? undefined : normalizePageId(id)
}

export function watchedPagesOf(value: unknown): readonly string[] {
  if (typeof value !== "string") return []
  const tokens = value
    .split(SEPARATORS)
    .map((token) => token.trim())
    .filter((token) => token !== "")
  const pages: string[] = []
  for (const [index, token] of tokens.entries()) {
    const pageId = PAGE_ID_EXACT.test(token) ? normalizePageId(token) : pageIdOfUrl(token)
    if (pageId === undefined) {
      throw new Error(`the pages setting entry ${index + 1} is not a Notion page ID or page URL`)
    }
    if (!pages.includes(pageId)) pages.push(pageId)
  }
  return pages
}
