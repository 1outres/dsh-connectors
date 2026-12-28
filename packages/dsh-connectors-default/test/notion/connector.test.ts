import { describe, expect, it } from "vitest"
import { notionConnector } from "../../src/notion/host/connector"
import { PAGES_SETTING } from "../../src/notion/host/settings"

const READ = [
  "search",
  "get_page_markdown",
  "get_page_properties",
  "list_blocks",
  "get_database",
  "get_data_source",
  "query_data_source",
  "list_comments",
  "list_users",
]

const WRITE = [
  "create_page",
  "update_properties",
  "append_blocks",
  "update_content",
  "update_block",
  "delete_block",
  "archive_page",
  "restore_page",
  "add_comment",
]

const connector = notionConnector()
const toolOf = (name: string) => {
  const found = connector.tools.find((tool) => tool.name === name)
  if (found === undefined) throw new Error(`no tool ${name}`)
  return found
}

describe("the Notion connector", () => {
  it("has the spec's tools and default permissions for the Main session", () => {
    const byPermission = (permission: string) =>
      connector.tools
        .filter((tool) => tool.permission.default === permission)
        .map((tool) => tool.name)
        .sort()
    expect(byPermission("allow")).toEqual([...READ].sort())
    expect(byPermission("ask")).toEqual([...WRITE].sort())
    expect(byPermission("disallow")).toEqual([])
    expect(connector).toMatchObject({
      id: "notion",
      name: { en: "Notion" },
      sessions: { bot: "main" },
      accounts: { kind: "credential", provider: "notion" },
      settings: [PAGES_SETTING],
      icon: { kind: "image", url: expect.stringMatching(/^data:image\/svg\+xml,/) },
    })
    expect(connector.tools).toHaveLength(READ.length + WRITE.length)
    expect(PAGES_SETTING).toMatchObject({
      key: "pages",
      kind: "text",
      maxLength: 4096,
      default: "",
      agent: { change: "never" },
    })
    expect(PAGES_SETTING.pattern).toBeTypeOf("string")
  })

  it("reads the target of every Ask tool and marks it exclusive", () => {
    for (const name of WRITE) {
      const tool = toolOf(name)
      expect(tool.snapshot, name).toBeTypeOf("function")
      expect(tool.recheck, name).toBeTypeOf("function")
      expect(tool.exclusive, name).toBe("write")
      expect(tool.readOnly, name).toBeUndefined()
    }
    for (const name of READ) {
      const tool = toolOf(name)
      expect(tool.snapshot, name).toBeUndefined()
      expect(tool.recheck, name).toBeUndefined()
      expect(tool.exclusive, name).toBeUndefined()
      expect(tool.readOnly, name).toBe(true)
    }
  })

  it("uses inputSchema for free-form JSON arguments", () => {
    for (const name of ["query_data_source", "create_page", "update_properties"]) {
      expect(toolOf(name).inputSchema, name).toBeDefined()
      expect(toolOf(name).parameters, name).toBeUndefined()
    }
    expect(toolOf("update_content").parameters).toBeDefined()
    expect(toolOf("update_content").inputSchema).toBeUndefined()
  })

  it("polls pages in batches and exposes page and comment events", () => {
    expect(connector.events?.kinds.map((kind) => kind.kind)).toEqual([
      "notion.page.created",
      "notion.page.edited",
      "notion.comment.created",
    ])
    expect(connector.events?.urgency).toBe("batched")
    expect(connector.events?.intervalMs).toBe(300_000)
  })
})
