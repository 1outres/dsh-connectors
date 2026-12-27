import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { ANN, BOB } from "./support/fake-cosense"
import { type ScrapboxSetup, scrapboxSetup, signal } from "./support/setup"

interface CursorShape {
  readonly projects: Record<
    string,
    { readonly pageUpdated: number; readonly projectUpdated: number }
  >
}

async function poll(setup: ScrapboxSetup, cursor?: ConnectorJson) {
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const events = setup.connector.events
  if (events === undefined) throw new Error("no events")
  const opened = await setup.open(record, signal())
  try {
    return await events.poll({ connection: opened.connection as never, signal: signal() }, cursor)
  } finally {
    await opened.release()
  }
}

const cursorOf = (value: ConnectorJson): CursorShape => value as unknown as CursorShape

describe("Cosense events", () => {
  it("starts without events and remembers every joined project", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    expect(first.events).toEqual([])
    expect(first.gap).toBeUndefined()
    expect(Object.keys(cursorOf(first.cursor).projects).sort()).toEqual(["help-jp", "private"])
    expect(setup.fake.calls("/api/pages/help-jp")).toEqual([])
    expect(setup.fake.calls("/api/pages/private")).toEqual([])
    expect(first.cursor).toMatchObject({
      projects: { "help-jp": { pageUpdated: expect.any(Number) } },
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
    expect(setup.fake.calls("/api/pages/help-jp").length).toBeGreaterThan(0)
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

  it("skips a project whose updated time did not change", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    const before = setup.fake.calls("/api/pages/help-jp").length
    const second = await poll(setup, first.cursor)
    expect(second.events).toEqual([])
    expect(setup.fake.calls("/api/pages/help-jp")).toHaveLength(before)
  })

  it("starts a new project without reporting its pages until it changes", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.addProject({ name: "new", publicVisible: true, members: [ANN.id] })
    const page = setup.fake.addPage("new", "New project page", [], { userId: BOB.id })
    const second = await poll(setup, first.cursor)
    expect(second.events).toEqual([])
    expect(cursorOf(second.cursor).projects.new).toMatchObject({
      pageUpdated: page.updated,
      projectUpdated: page.updated,
    })
    const project = setup.fake.projects.get("new")
    if (project === undefined) throw new Error("no fake project")
    page.updated = 1_700_000_950
    page.lastUpdateUserId = BOB.id
    project.updated = page.updated
    const third = await poll(setup, second.cursor)
    expect(third.events.map((event) => event.kind)).toEqual(["scrapbox.page.updated"])
  })

  it("drops a project that is gone and says so", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.projects.delete("private")
    const second = await poll(setup, first.cursor)
    expect(second.events).toEqual([])
    expect(second.gap).toContain("private")
    expect(cursorOf(second.cursor).projects.private).toBeUndefined()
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
    expect(setup.fake.calls("/api/pages/help-jp")).toHaveLength(10)
  })
})
