import type {
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorPoll,
} from "@loutres/dsh-connectors/contract"
import { oneLine } from "../../mail/library"
import type { NotionAccess } from "./access"
import { SUMMARY_CHARS } from "./model/limits"
import { pageTitle } from "./model/page"
import { truncate } from "./model/text"
import type { NotionPage } from "./notion/answers"

export const PAGE_CREATED = "notion.page.created"
export const PAGE_EDITED = "notion.page.edited"
export const POLL_INTERVAL_MS = 300_000

const PAGE_SIZE = 100
const MAX_PAGES = 2
const MAX_SEEN = 200

interface Cursor {
  readonly version: 1
  readonly watermark: string | null
  readonly seen: readonly string[]
}

const parseCursor = (value: ConnectorJson | undefined): Cursor | undefined => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  const record = value as { readonly [key: string]: ConnectorJson }
  if (record.version !== 1) return undefined
  const watermark = record.watermark
  const seen = record.seen
  if (watermark !== null && typeof watermark !== "string") return undefined
  if (!Array.isArray(seen) || !seen.every((id) => typeof id === "string")) return undefined
  return { version: 1, watermark, seen }
}

const latest = (pages: readonly NotionPage[]): string | null => {
  let time: string | null = null
  for (const page of pages) {
    if (time === null || page.last_edited_time > time) time = page.last_edited_time
  }
  return time
}

const boundaryIds = (pages: readonly NotionPage[], watermark: string | null): readonly string[] =>
  watermark === null
    ? []
    : pages.filter((page) => page.last_edited_time === watermark).map((page) => page.id)

async function recentPages(source: {
  readonly connection: { readonly access: NotionAccess }
  readonly signal: AbortSignal
}): Promise<{ readonly pages: readonly NotionPage[]; readonly hasMore: boolean }> {
  const pages: NotionPage[] = []
  let startCursor: string | undefined
  let hasMore = false
  for (let count = 0; count < MAX_PAGES; count += 1) {
    const found = await source.connection.access.client.searchPages(
      {
        inTrash: false,
        pageSize: PAGE_SIZE,
        ...(startCursor === undefined ? {} : { startCursor }),
      },
      source.signal,
    )
    pages.push(...found.results)
    hasMore = found.has_more
    if (!found.has_more || found.next_cursor === null) break
    startCursor = found.next_cursor
  }
  return { pages, hasMore }
}

function eventOf(page: NotionPage, previousWatermark: string, me: string): ConnectorEvent {
  const created = page.created_time > previousWatermark
  const title = pageTitle(page) || "(untitled)"
  const event: ConnectorEvent = {
    key: `notion:page:${page.id}:${page.last_edited_time}`,
    kind: created ? PAGE_CREATED : PAGE_EDITED,
    occurredAt: Date.parse(page.last_edited_time) || 0,
    summary: truncate(oneLine(`${title} · ${page.url}`), SUMMARY_CHARS),
    ref: { page_id: page.id, url: page.url },
    ...(page.last_edited_by?.id === me ? { own: true } : {}),
  }
  return event
}

function cursorOf(
  watermark: string | null,
  seen: readonly string[],
  gap: string | undefined,
): ConnectorPoll {
  const unique = [...new Set(seen)].slice(0, MAX_SEEN)
  return {
    events: [],
    cursor: { version: 1, watermark, seen: unique },
    ...(gap === undefined ? {} : { gap }),
  }
}

export function notionEvents(): ConnectorEventSource<NotionAccess> {
  return {
    kinds: [
      { kind: PAGE_CREATED, label: { en: "Page created", ja: "ページの作成" } },
      { kind: PAGE_EDITED, label: { en: "Page edited", ja: "ページの変更" } },
    ],
    urgency: "batched",
    intervalMs: POLL_INTERVAL_MS,
    async poll(source, value) {
      const cursor = parseCursor(value)
      const me = source.connection.access.me
      const { pages, hasMore } = await recentPages(source)

      if (cursor === undefined || cursor.watermark === null) {
        if (pages.length === 0) {
          return {
            events: [],
            cursor: { version: 1, watermark: null, seen: [] },
          }
        }
        const watermark = latest(pages)
        const gap =
          hasMore && watermark !== null && pages.at(-1)?.last_edited_time === watermark
            ? "more than 200 Notion pages share the newest edit time; some may be reported again"
            : undefined
        return cursorOf(watermark, boundaryIds(pages, watermark), gap)
      }

      const watermark = cursor.watermark
      const events: ConnectorEvent[] = []
      let reachedOlder = false
      let capped = false
      for (const [index, page] of pages.entries()) {
        if (page.last_edited_time > watermark) {
          events.push(eventOf(page, watermark, me))
        } else if (page.last_edited_time === watermark) {
          if (!cursor.seen.includes(page.id)) events.push(eventOf(page, watermark, me))
        } else {
          reachedOlder = true
          break
        }
        if (events.length >= MAX_SEEN) {
          capped = index + 1 < pages.length || hasMore
          break
        }
      }

      const gap =
        capped || (hasMore && !reachedOlder)
          ? "more than 200 Notion pages changed; some events may be missing"
          : undefined
      if (events.length === 0 && gap === undefined) {
        return { events: [], cursor: { version: 1, watermark, seen: cursor.seen } }
      }

      const newest = latest(pages)
      const nextWatermark = newest !== null && newest > watermark ? newest : watermark
      const previousSeen = nextWatermark === watermark ? cursor.seen : []
      const seen =
        nextWatermark === watermark
          ? [...previousSeen, ...boundaryIds(pages, nextWatermark)]
          : boundaryIds(pages, nextWatermark)
      const overflow = seen.length > MAX_SEEN
      const gapText =
        gap !== undefined
          ? gap
          : overflow
            ? "more than 200 Notion pages share the newest edit time; some may be reported again"
            : undefined
      const result: ConnectorPoll = {
        events,
        cursor: {
          version: 1,
          watermark: nextWatermark,
          seen: [...new Set(seen)].slice(0, MAX_SEEN),
        },
        ...(gapText === undefined ? {} : { gap: gapText }),
      }
      return result
    },
  }
}
