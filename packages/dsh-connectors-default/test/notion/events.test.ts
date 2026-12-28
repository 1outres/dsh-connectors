import type { ConnectorSettingValues } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { ANN, BOB, NOTION_BOT } from "./support/fake-notion"
import { notionSetup } from "./support/setup"

type Setup = Awaited<ReturnType<typeof notionSetup>>

async function poll(
  setup: Setup,
  cursor: Parameters<NonNullable<typeof setup.connector.events>["poll"]>[1],
  settings: ConnectorSettingValues = {},
) {
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const opened = await setup.open(record, new AbortController().signal)
  const events = setup.connector.events
  if (events === undefined) throw new Error("no events")
  try {
    return await events.poll(
      {
        connection: opened.connection as never,
        signal: new AbortController().signal,
        settings,
      },
      cursor,
    )
  } finally {
    await opened.release()
  }
}

function page(setup: Setup, id: string, created: string, edited: string, by = ANN.id) {
  return setup.fake.addPage({
    id,
    title: id,
    parent: { type: "page_id", page_id: "root" },
    createdTime: created,
    lastEditedTime: edited,
    lastEditedBy: by,
  })
}

const commentCalls = (setup: Setup, pageId: string) =>
  setup.fake.calls("/v1/comments").filter((request) => request.query.block_id === pageId)

const idOf = (n: number) => {
  const hex = n.toString(16).padStart(32, "0")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

describe("polling Notion page changes", () => {
  it("records a first cursor with no events, then finds created and edited pages", async () => {
    const setup = await notionSetup()
    await setup.ready()
    page(setup, "p1", "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    const seed = await poll(setup, undefined)
    expect(seed.events).toEqual([])
    expect(seed.cursor).toEqual({
      version: 1,
      watermark: "2026-12-28T01:00:00.000Z",
      seen: ["p1"],
      comments: {},
    })
    expect(setup.fake.calls("/v1/comments")).toEqual([])
    page(setup, "p2", "2026-12-28T00:59:00.000Z", "2026-12-28T01:01:00.000Z")
    page(setup, "p3", "2026-12-28T01:01:00.000Z", "2026-12-28T01:01:00.000Z")
    page(setup, "p4", "2026-12-28T00:59:00.000Z", "2026-12-28T01:02:00.000Z", NOTION_BOT.id)
    const polled = await poll(setup, seed.cursor)
    expect(polled.events.map((event) => event.kind).sort()).toEqual([
      "notion.page.created",
      "notion.page.edited",
      "notion.page.edited",
    ])
    expect(polled.events.find((event) => event.kind === "notion.page.created")).toMatchObject({
      key: "notion:page:p3:2026-12-28T01:01:00.000Z",
      ref: { page_id: "p3", url: `${setup.fake.url}/pages/p3` },
    })
    expect(
      polled.events.find(
        (event) => event.ref && (event.ref as { page_id?: string }).page_id === "p4",
      ),
    ).toMatchObject({
      own: true,
    })
    expect(polled.cursor).toEqual({
      version: 1,
      watermark: "2026-12-28T01:02:00.000Z",
      seen: ["p4"],
      comments: {},
    })
  })

  it("uses boundary ids to find a page with the same edit minute", async () => {
    const setup = await notionSetup()
    await setup.ready()
    page(setup, "p1", "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    const seed = await poll(setup, undefined)
    page(setup, "p2", "2026-12-28T00:59:00.000Z", "2026-12-28T01:00:00.000Z")
    const polled = await poll(setup, seed.cursor)
    expect(polled.events).toHaveLength(1)
    expect(polled.events[0]).toMatchObject({ kind: "notion.page.edited", ref: { page_id: "p2" } })
    expect(polled.cursor).toEqual({
      version: 1,
      watermark: "2026-12-28T01:00:00.000Z",
      seen: ["p1", "p2"],
      comments: {},
    })
  })

  it("does not report the same page twice and sets a gap above 200 changed pages", async () => {
    const setup = await notionSetup()
    await setup.ready()
    page(setup, "p1", "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    const seed = await poll(setup, undefined)
    for (let i = 0; i < 201; i += 1) {
      page(setup, `bulk-${i}`, "2026-12-28T00:59:00.000Z", "2026-12-28T01:01:00.000Z")
    }
    const polled = await poll(setup, seed.cursor)
    expect(polled.events).toHaveLength(200)
    expect(polled.gap).toContain("more than 200")
    const cursor = polled.cursor as {
      version: number
      watermark: string | null
      seen: readonly string[]
    }
    expect(cursor.watermark).toBe("2026-12-28T01:01:00.000Z")
    expect(cursor.seen.length).toBeLessThanOrEqual(200)
  })
})

describe("polling Notion comments", () => {
  it("baselines a watched page, then reports new comments and marks the account's own", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const p1 = idOf(1)
    page(setup, p1, "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    setup.fake.addComment({
      id: "c-old",
      pageId: p1,
      text: "Old comment",
      author: BOB.id,
      createdTime: "2026-12-28T01:00:00.000Z",
    })
    const seed = await poll(setup, undefined, { pages: p1 })
    expect(seed.events).toEqual([])
    expect(seed.cursor).toEqual({
      version: 1,
      watermark: "2026-12-28T01:00:00.000Z",
      seen: [p1],
      comments: {
        [p1]: { watermark: "2026-12-28T01:00:00.000Z", seen: ["c-old"] },
      },
    })
    const fresh = setup.fake.addComment({
      id: "c-new",
      pageId: p1,
      text: "Hello there\nnext line",
      author: NOTION_BOT.id,
      createdTime: "2026-12-28T01:01:00.000Z",
    })
    const polled = await poll(setup, seed.cursor, { pages: p1 })
    expect(polled.events).toEqual([
      {
        key: `notion:comment:${p1}:c-new:2026-12-28T01:01:00.000Z`,
        kind: "notion.comment.created",
        occurredAt: Date.parse("2026-12-28T01:01:00.000Z"),
        summary: `Comment on ${p1}: Hello there next line`,
        ref: {
          page_id: p1,
          comment_id: "c-new",
          discussion_id: fresh.discussionId,
        },
        own: true,
      },
    ])
    expect(polled.cursor).toMatchObject({
      comments: { [p1]: { watermark: "2026-12-28T01:01:00.000Z", seen: ["c-new"] } },
    })
    const again = await poll(setup, polled.cursor, { pages: p1 })
    expect(again.events).toEqual([])
  })

  it("finds a comment in the same minute through the boundary ids", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const p1 = idOf(1)
    page(setup, p1, "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    setup.fake.addComment({
      id: "c1",
      pageId: p1,
      text: "First",
      author: BOB.id,
      createdTime: "2026-12-28T01:00:00.000Z",
    })
    const seed = await poll(setup, undefined, { pages: p1 })
    setup.fake.addComment({
      id: "c2",
      pageId: p1,
      text: "Second",
      author: ANN.id,
      createdTime: "2026-12-28T01:00:00.000Z",
    })
    const polled = await poll(setup, seed.cursor, { pages: p1 })
    expect(polled.events).toHaveLength(1)
    expect(polled.events[0]).toMatchObject({
      key: `notion:comment:${p1}:c2:2026-12-28T01:00:00.000Z`,
      kind: "notion.comment.created",
      ref: { page_id: p1, comment_id: "c2" },
    })
    expect(polled.events[0]?.own).toBeUndefined()
    expect(polled.cursor).toMatchObject({
      comments: { [p1]: { watermark: "2026-12-28T01:00:00.000Z", seen: ["c1", "c2"] } },
    })
    const again = await poll(setup, polled.cursor, { pages: p1 })
    expect(again.events).toEqual([])
  })

  it("baselines a newly watched page, drops a removed page and never calls without pages", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const p1 = idOf(1)
    const p2 = idOf(2)
    page(setup, p1, "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    page(setup, p2, "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    const seed = await poll(setup, undefined, { pages: p1 })
    setup.fake.addComment({
      id: "c-old",
      pageId: p2,
      text: "Old comment",
      author: BOB.id,
      createdTime: "2026-12-28T01:00:00.000Z",
    })
    const added = await poll(setup, seed.cursor, { pages: `${p1}, ${p2}` })
    expect(added.events).toEqual([])
    expect(added.cursor).toMatchObject({
      comments: {
        [p1]: { watermark: null, seen: [] },
        [p2]: { watermark: "2026-12-28T01:00:00.000Z", seen: ["c-old"] },
      },
    })
    const before = setup.fake.calls("/v1/comments").length
    const onlyFirst = await poll(setup, added.cursor, { pages: p1 })
    expect(onlyFirst.cursor).toMatchObject({ comments: { [p1]: expect.any(Object) } })
    expect((onlyFirst.cursor as { comments: object }).comments).not.toHaveProperty(p2)
    const afterFirst = setup.fake.calls("/v1/comments").slice(before)
    expect(afterFirst.every((request) => request.query.block_id === p1)).toBe(true)
    const afterOnlyFirst = setup.fake.calls("/v1/comments").length
    const none = await poll(setup, onlyFirst.cursor, { pages: "" })
    expect(none.events).toEqual([])
    expect((none.cursor as { comments: object }).comments).toEqual({})
    expect(setup.fake.calls("/v1/comments")).toHaveLength(afterOnlyFirst)
  })

  it("caps the comment pages of one watched page and sets a gap", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const p1 = idOf(1)
    page(setup, p1, "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    for (let i = 0; i < 1001; i += 1) {
      setup.fake.addComment({
        id: `c-${i}`,
        pageId: p1,
        text: `Comment ${i}`,
        author: ANN.id,
        createdTime: "2026-12-28T01:00:00.000Z",
      })
    }
    const seed = await poll(setup, undefined, { pages: p1 })
    expect(seed.events).toEqual([])
    expect(seed.gap).toContain(p1)
    expect(commentCalls(setup, p1)).toHaveLength(10)
  })

  it("checks twenty watched pages per poll, sets a gap and continues with the rest later", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const ids = Array.from({ length: 21 }, (_, index) => idOf(index + 1))
    for (const id of ids) {
      page(setup, id, "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    }
    const settings = { pages: ids.join(",") }
    const first = await poll(setup, undefined, settings)
    expect(first.gap).toContain("20")
    expect(first.cursor).toMatchObject({ nextPage: ids[20] })
    expect(setup.fake.calls("/v1/comments")).toHaveLength(20)
    expect(setup.fake.calls("/v1/comments").some((call) => call.query.block_id === ids[20])).toBe(
      false,
    )
    const second = await poll(setup, first.cursor, settings)
    expect(second.gap).toContain("20")
    expect(second.cursor).toMatchObject({ nextPage: ids[19] })
    expect(setup.fake.calls("/v1/comments").some((call) => call.query.block_id === ids[20])).toBe(
      true,
    )
  })

  it("sets a gap for a watched page whose comments are not readable", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const p1 = idOf(1)
    setup.fake.fail("/v1/comments", {
      status: 404,
      code: "object_not_found",
      message: "Could not find page.",
    })
    const first = await poll(setup, undefined, { pages: p1 })
    expect(first.gap).toContain(p1)
    expect((first.cursor as { comments: object }).comments).toEqual({})
  })
})
