import type {
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorPoll,
  ConnectorSettingValues,
} from "@loutres/dsh-connectors/contract"
import { oneLine } from "../../mail/library"
import type { NotionAccess } from "./access"
import { SUMMARY_CHARS } from "./model/limits"
import { pageTitle } from "./model/page"
import { truncate } from "./model/text"
import { watchedPagesOf } from "./model/watch"
import type { NotionComment, NotionPage } from "./notion/answers"
import { NotionError } from "./notion/failure"

export const PAGE_CREATED = "notion.page.created"
export const PAGE_EDITED = "notion.page.edited"
export const COMMENT_CREATED = "notion.comment.created"
export const POLL_INTERVAL_MS = 300_000

const PAGE_SIZE = 100
const MAX_PAGES = 2
const MAX_SEEN = 200
const MAX_COMMENT_PAGES = 10
const MAX_WATCHED_PAGES = 20

type Boundary = {
  readonly watermark: string | null
  readonly seen: readonly string[]
}

interface Cursor extends Boundary {
  readonly version: 1
  readonly comments: Readonly<Record<string, Boundary>>
  readonly nextPage?: string
}

const stringList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string")

const recordOf = (value: unknown): value is { readonly [key: string]: unknown } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const boundaryOf = (value: unknown): Boundary | undefined => {
  if (!recordOf(value)) return undefined
  const watermark = value.watermark
  if (watermark !== null && typeof watermark !== "string") return undefined
  if (!stringList(value.seen)) return undefined
  return { watermark, seen: value.seen }
}

const parseCursor = (value: ConnectorJson | undefined): Cursor | undefined => {
  if (!recordOf(value)) return undefined
  if (value.version !== 1) return undefined
  const watermark = value.watermark
  if (watermark !== null && typeof watermark !== "string") return undefined
  if (!stringList(value.seen)) return undefined
  const comments: Record<string, Boundary> = {}
  if (value.comments !== undefined) {
    if (!recordOf(value.comments)) return undefined
    for (const [pageId, state] of Object.entries(value.comments)) {
      const boundary = boundaryOf(state)
      if (boundary === undefined) return undefined
      comments[pageId] = boundary
    }
  }
  const nextPage = value.nextPage
  if (nextPage !== undefined && typeof nextPage !== "string") return undefined
  return {
    version: 1,
    watermark,
    seen: value.seen,
    comments,
    ...(nextPage === undefined ? {} : { nextPage }),
  }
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

interface PagePollResult {
  readonly events: readonly ConnectorEvent[]
  readonly watermark: string | null
  readonly seen: readonly string[]
  readonly gap?: string
}

function pollPages(
  boundary: Boundary | undefined,
  pages: readonly NotionPage[],
  hasMore: boolean,
  me: string,
): PagePollResult {
  if (boundary === undefined || boundary.watermark === null) {
    if (pages.length === 0) return { events: [], watermark: null, seen: [] }
    const watermark = latest(pages)
    const gap =
      hasMore && watermark !== null && pages.at(-1)?.last_edited_time === watermark
        ? "more than 200 Notion pages share the newest edit time; some may be reported again"
        : undefined
    return {
      events: [],
      watermark,
      seen: boundaryIds(pages, watermark),
      ...(gap === undefined ? {} : { gap }),
    }
  }

  const watermark = boundary.watermark
  const events: ConnectorEvent[] = []
  let reachedOlder = false
  let capped = false
  for (const [index, page] of pages.entries()) {
    if (page.last_edited_time > watermark) {
      events.push(eventOf(page, watermark, me))
    } else if (page.last_edited_time === watermark) {
      if (!boundary.seen.includes(page.id)) events.push(eventOf(page, watermark, me))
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
    return { events: [], watermark, seen: boundary.seen }
  }

  const newest = latest(pages)
  const nextWatermark = newest !== null && newest > watermark ? newest : watermark
  const previousSeen = nextWatermark === watermark ? boundary.seen : []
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
  return {
    events,
    watermark: nextWatermark,
    seen: [...new Set(seen)].slice(0, MAX_SEEN),
    ...(gapText === undefined ? {} : { gap: gapText }),
  }
}

function commentEventOf(pageId: string, comment: NotionComment, me: string): ConnectorEvent {
  const text = oneLine(comment.rich_text.map((item) => item.plain_text).join(""))
  return {
    key: `notion:comment:${pageId}:${comment.id}:${comment.created_time}`,
    kind: COMMENT_CREATED,
    occurredAt: Date.parse(comment.created_time) || 0,
    summary: truncate(
      oneLine(text === "" ? `Comment on ${pageId}` : `Comment on ${pageId}: ${text}`),
      SUMMARY_CHARS,
    ),
    ref: {
      page_id: pageId,
      comment_id: comment.id,
      discussion_id: comment.discussion_id,
    },
    ...(comment.created_by?.id === me ? { own: true } : {}),
  }
}

const commentIdsAt = (comments: readonly NotionComment[], watermark: string): readonly string[] => [
  ...new Set(
    comments.filter((comment) => comment.created_time === watermark).map((comment) => comment.id),
  ),
]

interface BoundaryUpdate {
  readonly boundary: Boundary
  readonly overflow: boolean
}

function mergedBoundary(previous: Boundary, comments: readonly NotionComment[]): BoundaryUpdate {
  let newest: string | null = null
  for (const comment of comments) {
    if (newest === null || comment.created_time > newest) newest = comment.created_time
  }
  if (newest === null) return { boundary: previous, overflow: false }
  if (previous.watermark === null || newest > previous.watermark) {
    const ids = commentIdsAt(comments, newest)
    return {
      boundary: { watermark: newest, seen: ids.slice(0, MAX_SEEN) },
      overflow: ids.length > MAX_SEEN,
    }
  }
  if (newest === previous.watermark) {
    const ids = [...new Set([...previous.seen, ...commentIdsAt(comments, newest)])]
    return {
      boundary: { watermark: previous.watermark, seen: ids.slice(0, MAX_SEEN) },
      overflow: ids.length > MAX_SEEN,
    }
  }
  return { boundary: previous, overflow: false }
}

function isNewComment(comment: NotionComment, boundary: Boundary): boolean {
  if (boundary.watermark === null) return true
  if (comment.created_time > boundary.watermark) return true
  return comment.created_time === boundary.watermark && !boundary.seen.includes(comment.id)
}

async function recentComments(
  source: {
    readonly connection: { readonly access: NotionAccess }
    readonly signal: AbortSignal
  },
  pageId: string,
): Promise<{ readonly comments: readonly NotionComment[]; readonly hasMore: boolean }> {
  const comments: NotionComment[] = []
  let startCursor: string | undefined
  let hasMore = false
  for (let count = 0; count < MAX_COMMENT_PAGES; count += 1) {
    const found = await source.connection.access.client.comments(
      pageId,
      PAGE_SIZE,
      startCursor,
      source.signal,
    )
    comments.push(...found.results)
    hasMore = found.has_more
    if (!found.has_more || found.next_cursor === null) break
    startCursor = found.next_cursor
  }
  return { comments, hasMore }
}

const unreadableGap = (pageId: string) =>
  `The comments of the Notion page "${pageId}" are not readable.`

const overflowGap = (pageId: string) =>
  `More than ${MAX_SEEN} Notion comments on page "${pageId}" share the newest time; some may be reported again.`

interface CommentPollResult {
  readonly events: readonly ConnectorEvent[]
  readonly comments: Readonly<Record<string, Boundary>>
  readonly nextPage?: string
  readonly gaps: readonly string[]
}

async function pollComments(
  source: {
    readonly connection: { readonly access: NotionAccess }
    readonly signal: AbortSignal
    readonly settings: ConnectorSettingValues
  },
  cursor: Cursor | undefined,
  me: string,
): Promise<CommentPollResult> {
  const watched = watchedPagesOf(source.settings.pages)
  const watchedSet = new Set(watched)
  const comments: Record<string, Boundary> = {}
  for (const [pageId, boundary] of Object.entries(cursor?.comments ?? {})) {
    if (watchedSet.has(pageId)) comments[pageId] = boundary
  }
  if (watched.length === 0) return { events: [], comments: {}, gaps: [] }

  let start = 0
  if (cursor?.nextPage !== undefined) {
    const found = watched.indexOf(cursor.nextPage)
    if (found !== -1) start = found
  }
  const ordered = [...watched.slice(start), ...watched.slice(0, start)]
  const selected = ordered.slice(0, MAX_WATCHED_PAGES)
  const events: ConnectorEvent[] = []
  const gaps: string[] = []
  for (const pageId of selected) {
    const previous = comments[pageId]
    try {
      const found = await recentComments(source, pageId)
      if (found.hasMore) {
        gaps.push(
          previous === undefined
            ? `The Notion page "${pageId}" has more comments than its first read could cover.`
            : `The Notion page "${pageId}" has more comments than one poll can read; some new comments may be missing.`,
        )
      }
      if (previous === undefined) {
        const update = mergedBoundary({ watermark: null, seen: [] }, found.comments)
        comments[pageId] = update.boundary
        if (update.overflow) gaps.push(overflowGap(pageId))
        continue
      }
      for (const comment of found.comments) {
        if (isNewComment(comment, previous)) events.push(commentEventOf(pageId, comment, me))
      }
      const update = mergedBoundary(previous, found.comments)
      comments[pageId] = update.boundary
      if (update.overflow) gaps.push(overflowGap(pageId))
    } catch (error) {
      if (
        error instanceof NotionError &&
        (error.failure.kind === "not-found" || error.failure.kind === "denied")
      ) {
        delete comments[pageId]
        gaps.push(unreadableGap(pageId))
        continue
      }
      throw error
    }
  }
  const nextPage = ordered.length > MAX_WATCHED_PAGES ? ordered[MAX_WATCHED_PAGES] : undefined
  if (nextPage !== undefined) {
    gaps.push(
      `More than ${MAX_WATCHED_PAGES} Notion pages are watched; comments on the remaining pages are checked in later polls.`,
    )
  }
  return {
    events,
    comments,
    ...(nextPage === undefined ? {} : { nextPage }),
    gaps,
  }
}

export function notionEvents(): ConnectorEventSource<NotionAccess> {
  return {
    kinds: [
      { kind: PAGE_CREATED, label: { en: "Page created", ja: "ページの作成" } },
      { kind: PAGE_EDITED, label: { en: "Page edited", ja: "ページの変更" } },
      { kind: COMMENT_CREATED, label: { en: "Comment created", ja: "コメントの追加" } },
    ],
    urgency: "batched",
    intervalMs: POLL_INTERVAL_MS,
    async poll(source, value): Promise<ConnectorPoll> {
      const cursor = parseCursor(value)
      const me = source.connection.access.me
      const { pages, hasMore } = await recentPages(source)
      const pagePoll = pollPages(cursor, pages, hasMore, me)
      const commentPoll = await pollComments(source, cursor, me)
      const gaps = [...(pagePoll.gap === undefined ? [] : [pagePoll.gap]), ...commentPoll.gaps]
      return {
        events: [...pagePoll.events, ...commentPoll.events],
        cursor: {
          version: 1,
          watermark: pagePoll.watermark,
          seen: pagePoll.seen,
          comments: commentPoll.comments,
          ...(commentPoll.nextPage === undefined ? {} : { nextPage: commentPoll.nextPage }),
        },
        ...(gaps.length === 0 ? {} : { gap: gaps.join(" ") }),
      }
    },
  }
}
