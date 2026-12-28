import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { ANN, BOB } from "./support/fake-cosense"
import { type ScrapboxSetup, scrapboxSetup, signal } from "./support/setup"

interface CursorShape {
  readonly projects: Record<string, { readonly pageUpdated: number }>
}

async function poll(setup: ScrapboxSetup, cursor?: ConnectorJson, projects = "help-jp") {
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const events = setup.connector.events
  if (events === undefined) throw new Error("no events")
  const opened = await setup.open(record, signal())
  try {
    return await events.poll(
      { connection: opened.connection as never, signal: signal(), settings: { projects } },
      cursor,
    )
  } finally {
    await opened.release()
  }
}

const cursorOf = (value: ConnectorJson): CursorShape => value as unknown as CursorShape

const fullListCalls = (setup: ScrapboxSetup, project: string) =>
  setup.fake.calls(`/api/pages/${project}`).filter((request) => request.query.limit === "100")

describe("Cosense events", () => {
  it("baselines the configured project and reads no joined project list", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const before = setup.fake.seen.length
    const first = await poll(setup)
    expect(first.events).toEqual([])
    expect(first.gap).toBeUndefined()
    expect(cursorOf(first.cursor).projects).toEqual({ "help-jp": { pageUpdated: 0 } })
    expect(setup.fake.calls("/api/projects")).toEqual([])
    expect(setup.fake.calls("/api/pages/private")).toEqual([])
    expect(setup.fake.seen.slice(before).map((request) => request.query.limit)).toEqual(["1"])
  })

  it("baselines a configured project from its newest page", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Old page", ["body"], { userId: BOB.id })
    const first = await poll(setup)
    expect(first.events).toEqual([])
    expect(cursorOf(first.cursor).projects).toEqual({
      "help-jp": { pageUpdated: page.updated },
    })
  })

  it("reports a new page once and marks a page changed by the owner as own", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    const page = setup.fake.addPage("help-jp", "New page", ["body"], { userId: BOB.id })
    const second = await poll(setup, first.cursor)
    expect(second.events).toHaveLength(1)
    const [event] = second.events
    expect(event).toMatchObject({
      key: `scrapbox:help-jp:${page.id}:${page.updated}`,
      kind: "scrapbox.page.created",
      occurredAt: page.updated * 1000,
      own: false,
      ref: {
        project: "help-jp",
        page_id: page.id,
        title: "New page",
        url: `${setup.fake.url}/help-jp/New_page`,
      },
    })
    expect(event?.summary).toContain("New page")
    const third = await poll(setup, second.cursor)
    expect(third.events).toEqual([])
    expect(fullListCalls(setup, "help-jp").length).toBeGreaterThan(0)
    setup.fake.addPage("help-jp", "Mine", [], { userId: ANN.id })
    const fourth = await poll(setup, third.cursor)
    expect(fourth.events.map((event) => [event.kind, event.own])).toEqual([
      ["scrapbox.page.created", true],
    ])
  })

  it("reports an update as a change, not a creation", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    const page = setup.fake.addPage("help-jp", "Page", [], { userId: BOB.id })
    const second = await poll(setup, first.cursor)
    page.title = "Changed title"
    page.lines = page.lines.map((line, index) =>
      index === 0 ? { ...line, text: "Changed title" } : line,
    )
    page.updated = 1_700_000_900
    page.commitId = "commit-changed"
    page.lastUpdateUserId = BOB.id
    const project = setup.fake.projects.get("help-jp")
    if (project === undefined) throw new Error("no fake project")
    project.updated = page.updated
    const third = await poll(setup, second.cursor)
    expect(third.events).toHaveLength(1)
    expect(third.events[0]).toMatchObject({
      key: `scrapbox:help-jp:${page.id}:${page.updated}`,
      kind: "scrapbox.page.updated",
      occurredAt: page.updated * 1000,
      own: false,
      ref: { title: "Changed title" },
    })
    expect(third.events[0]?.summary).toContain("Changed title")
  })

  it("skips the page list when the newest page did not change", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    const before = fullListCalls(setup, "help-jp").length
    const second = await poll(setup, first.cursor)
    expect(second.events).toEqual([])
    expect(fullListCalls(setup, "help-jp")).toHaveLength(before)
  })

  it("starts a project newly added to the setting without reporting its pages", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.addProject({ name: "new", publicVisible: true, members: [ANN.id] })
    const page = setup.fake.addPage("new", "New project page", [], { userId: BOB.id })
    const second = await poll(setup, first.cursor, "help-jp,new")
    expect(second.events).toEqual([])
    expect(cursorOf(second.cursor).projects.new).toEqual({ pageUpdated: page.updated })
    const project = setup.fake.projects.get("new")
    if (project === undefined) throw new Error("no fake project")
    page.updated = 1_700_000_950
    page.lastUpdateUserId = BOB.id
    project.updated = page.updated
    const third = await poll(setup, second.cursor, "help-jp,new")
    expect(third.events.map((event) => event.kind)).toEqual(["scrapbox.page.updated"])
  })

  it("drops a project removed from the setting without a gap", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup, undefined, "help-jp,private")
    expect(Object.keys(cursorOf(first.cursor).projects).sort()).toEqual(["help-jp", "private"])
    setup.fake.addPage("private", "Private page", [], { userId: BOB.id })
    const second = await poll(setup, first.cursor, "help-jp")
    expect(second.events).toEqual([])
    expect(second.gap).toBeUndefined()
    expect(Object.keys(cursorOf(second.cursor).projects)).toEqual(["help-jp"])
  })

  it("polls only the configured projects", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.addPage("private", "Private page", [], { userId: BOB.id })
    const second = await poll(setup, first.cursor)
    expect(second.events).toEqual([])
    expect(setup.fake.calls("/api/pages/private")).toEqual([])
  })

  it("sends no events and makes no API calls with an empty setting", async () => {
    const setup = await scrapboxSetup()
    await setup.ready(undefined, "")
    const before = setup.fake.seen.length
    const first = await poll(setup, undefined, "")
    expect(first).toEqual({ events: [], cursor: { projects: {} } })
    expect(setup.fake.seen).toHaveLength(before)
  })

  it("caps a project at 1000 pages and says that some changes were not reported", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    for (let index = 0; index < 1001; index += 1) {
      setup.fake.addPage("help-jp", `Page ${index}`, [], { userId: BOB.id })
    }
    const second = await poll(setup, first.cursor)
    expect(second.events).toHaveLength(1000)
    expect(second.gap).toBeDefined()
    expect(fullListCalls(setup, "help-jp")).toHaveLength(10)
  })
})
