import { describe, expect, it } from "vitest"
import { notionSetup } from "./support/setup"

const title = (text: string) => ({ title: [{ text: { content: text } }] })

function addTasks(setup: Awaited<ReturnType<typeof notionSetup>>) {
  const source = setup.fake.addDataSource({
    id: "ds-1",
    title: "Tasks",
    parent: { type: "database_id", database_id: "db-1" },
    properties: {
      Name: { id: "title", type: "title" },
      Status: { id: "st", type: "status", options: ["Open", "Done"] },
      Done: { id: "dn", type: "checkbox" },
      Tags: { id: "tg", type: "multi_select", options: ["a", "b"] },
    },
  })
  const database = setup.fake.addDatabase({ id: "db-1", title: "Work", dataSourceIds: ["ds-1"] })
  const first = setup.fake.addPage({
    title: "First",
    parent: { type: "data_source_id", data_source_id: "ds-1" },
    properties: {
      Name: title("First"),
      Status: { status: { name: "Open" } },
      Done: { checkbox: false },
      Tags: { multi_select: [{ name: "a" }] },
    },
    markdown: "# First\n\nHello",
  })
  const second = setup.fake.addPage({
    title: "Second",
    parent: { type: "data_source_id", data_source_id: "ds-1" },
    properties: {
      Name: title("Second"),
      Status: { status: { name: "Done" } },
      Done: { checkbox: true },
      Tags: { multi_select: [{ name: "b" }] },
    },
    markdown: "Second body",
  })
  return { source, database, first, second }
}

describe("reading Notion", () => {
  it("searches pages and data sources with the pinned version", async () => {
    const setup = await notionSetup()
    await setup.ready()
    addTasks(setup)
    const reply = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "search",
        args: { account: setup.connectionStore.list()[0]?.label, object: "page" } as never,
      },
      new AbortController().signal,
    )
    expect(reply.text).toContain("First")
    expect(reply.text).toContain("Second")
    expect(reply.data.result).toMatchObject({
      results: [
        { id: "page-1", title: "First" },
        { id: "page-2", title: "Second" },
      ],
    })
    const [call] = setup.fake.calls("/v1/search")
    expect(call?.body).toMatchObject({
      filter: { property: "object", value: "page" },
      sort: { timestamp: "last_edited_time", direction: "descending" },
    })
    expect(call?.headers["notion-version"]).toBe("2026-12-01")
  })

  it("reads a page as Markdown, with offsets and unknown block ids", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const page = setup.fake.addPage({
      title: "Long",
      parent: { type: "page_id", page_id: "parent" },
      markdown: "# Long\n\nOne two three\n",
      truncated: true,
      unknownBlockIds: ["block-unknown"],
    })
    const whole = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "get_page_markdown",
        args: { account: setup.connectionStore.list()[0]?.label, page_id: page.id } as never,
      },
      new AbortController().signal,
    )
    expect(whole.text).toContain("# Long")
    expect(whole.text).toContain("block-unknown")
    expect(whole.data.result).toMatchObject({
      id: page.id,
      truncated: true,
      unknownBlockIds: ["block-unknown"],
    })
    const offset = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "get_page_markdown",
        args: {
          account: setup.connectionStore.list()[0]?.label,
          page_id: page.id,
          offset: 7,
        } as never,
      },
      new AbortController().signal,
    )
    expect(offset.data.result).toMatchObject({ offset: 7, total: page.markdown.length })
    expect(setup.fake.calls("/v1/pages/page-1/markdown")[0]?.query).toEqual({
      markdown_version: "v2",
    })
  })

  it("reads properties and one property item", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const { first } = addTasks(setup)
    const properties = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "get_page_properties",
        args: { account: setup.connectionStore.list()[0]?.label, page_id: first.id } as never,
      },
      new AbortController().signal,
    )
    expect(properties.text).toContain("Page page-1: First")
    expect(properties.text).toContain("Status: Open")
    expect(properties.text).toContain("Done: unchecked")
    expect(properties.data.result).toMatchObject({ id: first.id, title: "First" })
    const one = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "get_page_properties",
        args: {
          account: setup.connectionStore.list()[0]?.label,
          page_id: first.id,
          property_id: "st",
        } as never,
      },
      new AbortController().signal,
    )
    expect(one.text).toContain("Open")
    expect(setup.fake.calls("/v1/pages/page-1/properties/st")[0]?.method).toBe("GET")
  })

  it("reads property items by decoded URL-encoded ids as segments", async () => {
    const setup = await notionSetup()
    await setup.ready()
    setup.fake.addDataSource({
      id: "ds-odd",
      title: "Odd",
      parent: { type: "database_id", database_id: "db-odd" },
      properties: {
        Name: { id: "title", type: "title" },
        Weird: { id: "\\?a", type: "rich_text" },
        Slash: { id: "a/b", type: "rich_text" },
      },
    })
    const page = setup.fake.addPage({
      title: "Odd page",
      parent: { type: "data_source_id", data_source_id: "ds-odd" },
      properties: {
        Name: title("Odd page"),
        Weird: { rich_text: [{ text: { content: "backslash value" } }] },
        Slash: { rich_text: [{ text: { content: "slash value" } }] },
      },
      markdown: "",
    })
    const cases: [string, string, string][] = [
      ["%5C%3Fa", "\\?a", "backslash value"],
      ["a%2Fb", "a/b", "slash value"],
      ["title", "title", "Odd page"],
    ]
    for (const [propertyId, decoded, expected] of cases) {
      const reply = await setup.broker.call(
        {
          botId: "b1",
          sessionId: "main-1",
          caller: "main",
          connectorId: "notion",
          tool: "get_page_properties",
          args: {
            account: setup.connectionStore.list()[0]?.label,
            page_id: page.id,
            property_id: propertyId,
          } as never,
        },
        new AbortController().signal,
      )
      expect(reply.text).toContain(expected)
      const path = `/v1/pages/${page.id}/properties/${encodeURIComponent(decoded)}`
      expect(setup.fake.calls(path)).toHaveLength(1)
    }
  })

  it("refuses a property id with a broken URL encoding before it sends a request", async () => {
    const setup = await notionSetup()
    await setup.ready()
    await expect(
      setup.broker.call(
        {
          botId: "b1",
          sessionId: "main-1",
          caller: "main",
          connectorId: "notion",
          tool: "get_page_properties",
          args: {
            account: setup.connectionStore.list()[0]?.label,
            page_id: "page-1",
            property_id: "%zz",
          } as never,
        },
        new AbortController().signal,
      ),
    ).rejects.toThrow("property_id")
    expect(setup.fake.calls("/v1/pages/page-1/properties/%25zz")).toEqual([])
  })

  it("lists direct blocks and reads database and data source schema", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const { first, database, source } = addTasks(setup)
    setup.fake.addBlock({ parentId: first.id, text: "Hello block" })
    setup.fake.addBlock({ parentId: first.id, type: "to_do", text: "Todo", checked: true })
    const blocks = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "list_blocks",
        args: { account: setup.connectionStore.list()[0]?.label, block_id: first.id } as never,
      },
      new AbortController().signal,
    )
    expect(blocks.text).toContain("Hello block")
    expect(blocks.text).toContain("to_do")
    expect(blocks.data.result).toMatchObject({
      blocks: [
        { type: "paragraph", text: "Hello block" },
        { type: "to_do", checked: true, text: "Todo" },
      ],
    })
    const db = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "get_database",
        args: {
          account: setup.connectionStore.list()[0]?.label,
          database_id: database.id,
        } as never,
      },
      new AbortController().signal,
    )
    expect(db.text).toContain("Tasks")
    expect(db.data.result).toMatchObject({ dataSources: [{ id: source.id }] })
    const ds = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "get_data_source",
        args: {
          account: setup.connectionStore.list()[0]?.label,
          data_source_id: source.id,
        } as never,
      },
      new AbortController().signal,
    )
    expect(ds.text).toContain("Status")
    expect(ds.data.result).toMatchObject({
      properties: {
        Name: { id: "title", type: "title" },
        Status: { id: "st", type: "status", options: ["Open", "Done"] },
      },
    })
  })

  it("queries a data source with Notion filter and sorts and asks for selected properties", async () => {
    const setup = await notionSetup()
    await setup.ready()
    addTasks(setup)
    const reply = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "query_data_source",
        args: {
          account: setup.connectionStore.list()[0]?.label,
          data_source_id: "ds-1",
          filter: { property: "Done", checkbox: { equals: true } },
          sorts: [{ property: "Name", direction: "ascending" }],
          filter_properties: ["Done"],
        } as never,
      },
      new AbortController().signal,
    )
    expect(reply.text).toContain("Second")
    expect(reply.text).not.toContain("First")
    expect(reply.text).toContain("Done")
    const calls = setup.fake.calls("/v1/data_sources/ds-1/query")
    expect(calls).toHaveLength(1)
    expect(calls[0]?.query.filter_properties).toEqual(["title", "Done"])
    expect(calls[0]?.body).toMatchObject({
      filter: { property: "Done", checkbox: { equals: true } },
      sorts: [{ property: "Name", direction: "ascending" }],
    })
    expect(reply.data.result).toMatchObject({ results: [{ id: "page-2", title: "Second" }] })
  })

  it("queries more filter properties than the old cap in one request", async () => {
    const setup = await notionSetup()
    await setup.ready()
    addTasks(setup)
    const names = ["Name", "Status", "Done", "Tags", "P1", "P2", "P3", "P4", "P5", "P6"]
    const reply = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "query_data_source",
        args: {
          account: setup.connectionStore.list()[0]?.label,
          data_source_id: "ds-1",
          filter_properties: names,
        } as never,
      },
      new AbortController().signal,
    )
    expect(reply.text).toContain("Second")
    const calls = setup.fake.calls("/v1/data_sources/ds-1/query")
    expect(calls).toHaveLength(1)
    expect(calls[0]?.query.filter_properties).toEqual(["title", ...names])
  })

  it("lists comments and users", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const { first } = addTasks(setup)
    setup.fake.addComment({ pageId: first.id, text: "A comment" })
    const comments = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "list_comments",
        args: { account: setup.connectionStore.list()[0]?.label, block_id: first.id } as never,
      },
      new AbortController().signal,
    )
    expect(comments.text).toContain("A comment")
    expect(comments.data.result).toMatchObject({ comments: [{ text: "A comment" }] })
    const users = await setup.broker.call(
      {
        botId: "b1",
        sessionId: "main-1",
        caller: "main",
        connectorId: "notion",
        tool: "list_users",
        args: { account: setup.connectionStore.list()[0]?.label } as never,
      },
      new AbortController().signal,
    )
    expect(users.text).toContain("Ann")
    expect(users.text).toContain("Bob")
  })
})
