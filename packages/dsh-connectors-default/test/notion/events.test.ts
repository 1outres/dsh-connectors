import { describe, expect, it } from "vitest"
import { ANN, NOTION_BOT } from "./support/fake-notion"
import { notionSetup } from "./support/setup"

async function source(setup: Awaited<ReturnType<typeof notionSetup>>) {
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const opened = await setup.open(record, new AbortController().signal)
  return { connection: opened.connection, release: opened.release }
}

function page(
  setup: Awaited<ReturnType<typeof notionSetup>>,
  id: string,
  created: string,
  edited: string,
  by = ANN.id,
) {
  return setup.fake.addPage({
    id,
    title: id,
    parent: { type: "page_id", page_id: "root" },
    createdTime: created,
    lastEditedTime: edited,
    lastEditedBy: by,
  })
}

describe("polling Notion page changes", () => {
  it("records a first cursor with no events, then finds created and edited pages", async () => {
    const setup = await notionSetup()
    await setup.ready()
    page(setup, "p1", "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    const firstSource = await source(setup)
    const events = setup.connector.events
    if (events === undefined) throw new Error("no events")
    const seed = await events.poll(
      { connection: firstSource.connection as never, signal: new AbortController().signal },
      undefined,
    )
    await firstSource.release()
    expect(seed.events).toEqual([])
    expect(seed.cursor).toEqual({
      version: 1,
      watermark: "2026-12-28T01:00:00.000Z",
      seen: ["p1"],
    })
    page(setup, "p2", "2026-12-28T00:59:00.000Z", "2026-12-28T01:01:00.000Z")
    page(setup, "p3", "2026-12-28T01:01:00.000Z", "2026-12-28T01:01:00.000Z")
    page(setup, "p4", "2026-12-28T00:59:00.000Z", "2026-12-28T01:02:00.000Z", NOTION_BOT.id)
    const nextSource = await source(setup)
    const polled = await events.poll(
      { connection: nextSource.connection as never, signal: new AbortController().signal },
      seed.cursor,
    )
    await nextSource.release()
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
    })
  })

  it("uses boundary ids to find a page with the same edit minute", async () => {
    const setup = await notionSetup()
    await setup.ready()
    page(setup, "p1", "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    const events = setup.connector.events
    if (events === undefined) throw new Error("no events")
    const opened = await source(setup)
    const seed = await events.poll(
      { connection: opened.connection as never, signal: new AbortController().signal },
      undefined,
    )
    await opened.release()
    page(setup, "p2", "2026-12-28T00:59:00.000Z", "2026-12-28T01:00:00.000Z")
    const openedAgain = await source(setup)
    const polled = await events.poll(
      { connection: openedAgain.connection as never, signal: new AbortController().signal },
      seed.cursor,
    )
    await openedAgain.release()
    expect(polled.events).toHaveLength(1)
    expect(polled.events[0]).toMatchObject({ kind: "notion.page.edited", ref: { page_id: "p2" } })
    expect(polled.cursor).toEqual({
      version: 1,
      watermark: "2026-12-28T01:00:00.000Z",
      seen: ["p1", "p2"],
    })
  })

  it("does not report the same page twice and sets a gap above 200 changed pages", async () => {
    const setup = await notionSetup()
    await setup.ready()
    page(setup, "p1", "2026-12-28T01:00:00.000Z", "2026-12-28T01:00:00.000Z")
    const events = setup.connector.events
    if (events === undefined) throw new Error("no events")
    const opened = await source(setup)
    const seed = await events.poll(
      { connection: opened.connection as never, signal: new AbortController().signal },
      undefined,
    )
    await opened.release()
    for (let i = 0; i < 201; i += 1) {
      page(setup, `bulk-${i}`, "2026-12-28T00:59:00.000Z", "2026-12-28T01:01:00.000Z")
    }
    const openedAgain = await source(setup)
    const polled = await events.poll(
      { connection: openedAgain.connection as never, signal: new AbortController().signal },
      seed.cursor,
    )
    await openedAgain.release()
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
