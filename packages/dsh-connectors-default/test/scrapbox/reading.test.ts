import { describe, expect, it } from "vitest"
import { outputOf, run, scrapboxSetup } from "./support/setup"

interface PageListData {
  readonly count: number
  readonly pages: readonly { readonly title: string; readonly id: string }[]
}

interface SearchData {
  readonly count: number
  readonly pages: readonly { readonly title: string; readonly lines: readonly string[] }[]
}

describe("the Cosense reading tools", () => {
  it("searches titles and lines and passes the mode to Cosense", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Alpha", ["apple banana", "other"])
    setup.fake.addPage("help-jp", "Beta", ["apple", "cherry"])
    const lines = outputOf(
      await run(setup, "search", { project: "help-jp", query: "apple", limit: 10 }),
    )
    expect(lines.text).toContain("Alpha")
    expect(lines.text).toContain("apple banana")
    const data = lines.data as unknown as SearchData
    expect(data.count).toBe(2)
    expect(data.pages.map((page) => page.title).sort()).toEqual(["Alpha", "Beta"])
    const title = outputOf(
      await run(setup, "search", {
        project: "help-jp",
        query: "Alpha",
        mode: "title",
        limit: 10,
      }),
    )
    expect((title.data as unknown as SearchData).pages.map((page) => page.title)).toEqual(["Alpha"])
    const any = outputOf(
      await run(setup, "search", {
        project: "help-jp",
        query: "banana cherry",
        match: "any",
        limit: 10,
      }),
    )
    expect((any.data as unknown as SearchData).pages.map((page) => page.title).sort()).toEqual([
      "Alpha",
      "Beta",
    ])
  })

  it("refuses a project that is not in the connector settings", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    await expect(run(setup, "search", { project: "other", query: "apple" })).rejects.toThrow(
      /not one of this connector's projects/,
    )
  })

  it("refuses every tool until the projects setting is set", async () => {
    const setup = await scrapboxSetup({ projects: "" })
    await setup.ready()
    await expect(run(setup, "read_page", { project: "help-jp", title: "Alpha" })).rejects.toThrow(
      /No Cosense projects are set/,
    )
    expect(setup.fake.calls("/api/pages/v2/help-jp/Alpha")).toEqual([])
  })

  it("reads a page with its lines and metadata", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["Line one", "Line two"])
    const output = outputOf(await run(setup, "read_page", { project: "help-jp", title: "Page" }))
    expect(output.text).toContain("Line one")
    expect(output.text).toContain("Line two")
    expect(output.data).toMatchObject({
      project: "help-jp",
      title: "Page",
      id: page.id,
      commitId: page.commitId,
      offset: 0,
      nextOffset: null,
      lines: 3,
      links: [],
      icons: [],
      files: [],
    })
  })

  it("reads a long page in parts with offset and limit", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Page", ["Line one", "Line two"])
    const output = outputOf(
      await run(setup, "read_page", { project: "help-jp", title: "Page", offset: 5, limit: 10 }),
    )
    expect(output.text).toContain("Line one\nL")
    expect(output.data).toMatchObject({ offset: 5, length: 10, nextOffset: 15 })
  })

  it("says when the page is missing", async () => {
    const setup = await scrapboxSetup({ projects: "help-jp, private" })
    await setup.ready()
    await expect(
      run(setup, "read_page", { project: "help-jp", title: "No such page" }),
    ).rejects.toThrow(/There is no page named "No such page" in project "help-jp"/)
    await expect(
      run(setup, "read_page", { project: "private", title: "No such page" }),
    ).rejects.toThrow(/There is no page named "No such page" in project "private"/)
  })

  it("keeps a very long page within the result limit", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Long", ["x".repeat(150_000)])
    const output = outputOf(await run(setup, "read_page", { project: "help-jp", title: "Long" }))
    expect(output.text.length).toBeLessThanOrEqual(100_000)
    expect(JSON.stringify(output.data).length).toBeLessThanOrEqual(100_000)
    expect(output.text).toContain("more characters")
    expect(output.data).toMatchObject({ characters: 150_005, nextOffset: expect.any(Number) })
  })

  it("lists pages with sort, limit and skip", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "First", [], { updated: 100 })
    setup.fake.addPage("help-jp", "Second", [], { updated: 300 })
    setup.fake.addPage("help-jp", "Third", [], { updated: 200 })
    const first = outputOf(await run(setup, "list_pages", { project: "help-jp", limit: 2 }))
    const data = first.data as unknown as PageListData
    expect(data.count).toBe(3)
    expect(data.pages.map((page) => page.title)).toEqual(["Second", "Third"])
    expect(first.text).toContain("Second")
    const next = outputOf(await run(setup, "list_pages", { project: "help-jp", limit: 2, skip: 2 }))
    expect((next.data as unknown as PageListData).pages.map((page) => page.title)).toEqual([
      "First",
    ])
  })

  it("keeps a 1000-page list within the result limit", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    for (let index = 0; index < 1000; index += 1) {
      setup.fake.addPage("help-jp", `Page ${index}`, [])
    }
    const output = outputOf(await run(setup, "list_pages", { project: "help-jp", limit: 1000 }))
    expect(output.text.length).toBeLessThanOrEqual(64_000)
    expect(JSON.stringify(output.data).length).toBeLessThanOrEqual(64_000)
  })

  it("lists 1-hop and 2-hop related pages with a cursor", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Target", [])
    setup.fake.addPage("help-jp", "Linker", ["[Target]"])
    setup.fake.addPage("help-jp", "Second", ["[Linker]"])
    setup.fake.addPage("help-jp", "Linker2", ["[Target]"])
    const one = outputOf(
      await run(setup, "related_pages", { project: "help-jp", title: "Target", limit: 1 }),
    )
    expect(one.text).toContain("Linker")
    const data = one.data as unknown as {
      readonly pages: readonly { readonly title: string }[]
      readonly pagination: { readonly hasNext: boolean; readonly nextId: string | null }
    }
    expect(data.pages).toHaveLength(1)
    expect(data.pagination.hasNext).toBe(true)
    const next = outputOf(
      await run(setup, "related_pages", {
        project: "help-jp",
        title: "Target",
        limit: 1,
        cursor: data.pagination.nextId,
      }),
    )
    expect((next.data as unknown as typeof data).pages[0]?.title).not.toBe(data.pages[0]?.title)
    const two = outputOf(
      await run(setup, "related_pages", { project: "help-jp", title: "Target", hop: 2 }),
    )
    expect((two.data as unknown as typeof data).pages.map((page) => page.title)).toEqual(["Second"])
  })

  it("keeps a 1000-page related list within the result limit", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Target", [])
    for (let index = 0; index < 1000; index += 1) {
      setup.fake.addPage("help-jp", `Related ${index}`, ["[Target]"])
    }
    const output = outputOf(
      await run(setup, "related_pages", {
        project: "help-jp",
        title: "Target",
        limit: 1000,
      }),
    )
    expect(output.text.length).toBeLessThanOrEqual(64_000)
    expect(JSON.stringify(output.data).length).toBeLessThanOrEqual(64_000)
  }, 20_000)
})
