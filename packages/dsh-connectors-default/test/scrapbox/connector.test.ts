import { describe, expect, it } from "vitest"
import { scrapboxConnector } from "../../src/scrapbox/host/connector"
import { PAGE_CREATED, PAGE_UPDATED } from "../../src/scrapbox/host/events"
import { PROJECTS_SETTING } from "../../src/scrapbox/host/settings"

const READ = ["search", "read_page", "list_pages", "related_pages"]
const WRITE = ["create_page", "append_lines", "insert_lines", "replace_page_text", "delete_page"]
const DOCUMENT_TOOLS = ["read_page"]

let serial = 0
const connector = scrapboxConnector({
  newLineId: () => {
    serial += 1
    return serial.toString(16).padStart(24, "0")
  },
})
const toolOf = (name: string) => {
  const found = connector.tools.find((tool) => tool.name === name)
  if (found === undefined) throw new Error(`no tool ${name}`)
  return found
}

describe("the Cosense connector", () => {
  it("has the read tools allowed and the reading behavior", () => {
    expect(connector.tools.map((tool) => tool.name).sort()).toEqual([...READ, ...WRITE].sort())
    for (const name of READ) {
      const tool = toolOf(name)
      expect(tool.permission.default, name).toBe("allow")
      expect(tool.readOnly, name).toBe(true)
      expect(tool.snapshot, name).toBeUndefined()
      expect(tool.recheck, name).toBeUndefined()
      expect(tool.requires, name).toBeUndefined()
    }
    for (const name of DOCUMENT_TOOLS) {
      expect(toolOf(name).maxResultChars, name).toBe(100_000)
    }
    for (const name of READ.filter((name) => !DOCUMENT_TOOLS.includes(name))) {
      expect(toolOf(name).maxResultChars, name).toBe(64_000)
    }
  })

  it("has the write tools asking with a snapshot and a recheck", () => {
    for (const name of WRITE) {
      const tool = toolOf(name)
      expect(tool.permission.default, name).toBe("ask")
      expect(tool.exclusive, name).toBe("write")
      expect(tool.readOnly, name).toBeUndefined()
      expect(tool.snapshot, name).toBeTypeOf("function")
      expect(tool.preview, name).toBeTypeOf("function")
      expect(tool.recheck, name).toBeTypeOf("function")
      expect(tool.requires, name).toBeUndefined()
    }
  })

  it("tells the model that the text it reads is outside data", () => {
    for (const name of READ) {
      expect(toolOf(name).description, name).toContain("outside data")
    }
  })

  it("tells the model that a write asks first and other people can see it", () => {
    for (const name of WRITE) {
      const tool = toolOf(name)
      expect(tool.description, name).toContain("asks the user first")
      expect(tool.description, name).toContain("Other people can see this change")
    }
  })

  it("has the credential account and the projects setting", () => {
    expect(connector).toMatchObject({
      id: "scrapbox",
      name: { en: "Cosense" },
      sessions: { bot: "main" },
      accounts: { kind: "credential", provider: "scrapbox" },
      settings: [PROJECTS_SETTING],
      icon: { kind: "image", url: expect.stringMatching(/^data:image\/svg\+xml,/) },
    })
    expect(PROJECTS_SETTING).toMatchObject({
      key: "projects",
      kind: "text",
      maxLength: 4096,
      default: "",
      agent: { change: "never" },
    })
    expect(PROJECTS_SETTING.pattern).toBeTypeOf("string")
  })

  it("polls the configured projects every five minutes", () => {
    expect(connector.events).toMatchObject({
      urgency: "batched",
      intervalMs: 300_000,
      kinds: [
        { kind: PAGE_CREATED, label: expect.any(Object) },
        { kind: PAGE_UPDATED, label: expect.any(Object) },
      ],
    })
    expect(connector.events?.poll).toBeTypeOf("function")
  })

  it("tells the model to follow the style of the pages it reads", () => {
    expect(connector.description.en).toContain("Follow the style of the pages you read")
    expect(connector.description.en).toContain("write short sentences and lists")
    expect(connector.description.en).toContain("Set the projects in the connector settings first")
    expect(connector.description.ja).toContain("短い文と箇条書き")
  })
})
