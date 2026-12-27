import { describe, expect, it } from "vitest"
import { blockSummary, pageTitle, parentOf } from "../../src/notion/host/model/page"
import { renderPropertyValue, titleOfProperties } from "../../src/notion/host/model/properties"
import { richTextMarkdown, richTextPlain } from "../../src/notion/host/model/rich-text"
import { truncate } from "../../src/notion/host/model/text"
import type { NotionBlock, NotionPage } from "../../src/notion/host/notion/answers"

describe("Notion model text", () => {
  it("renders property values of the common types and write shapes", () => {
    expect(renderPropertyValue({ type: "title", title: [{ text: { content: "Hello" } }] })).toBe(
      "Hello",
    )
    expect(renderPropertyValue({ status: { name: "Done" } })).toBe("Done")
    expect(renderPropertyValue({ checkbox: true })).toBe("checked")
    expect(renderPropertyValue({ multi_select: [{ name: "a" }, { name: "b" }] })).toBe("a, b")
    expect(renderPropertyValue({ date: { start: "2026-12-28", end: null } })).toBe("2026-12-28")
    expect(renderPropertyValue({ number: null })).toBe("")
  })

  it("takes the title from the title property and falls back to its name", () => {
    expect(titleOfProperties({ Name: { type: "title", title: [{ plain_text: "Task" }] } })).toBe(
      "Task",
    )
    expect(titleOfProperties({ Name: { type: "title", title: [] } })).toBe("Name")
    expect(
      pageTitle({
        object: "page",
        id: "p",
        created_time: "",
        last_edited_time: "",
        in_trash: false,
        url: "https://notion.test/p",
        parent: { type: "page_id", page_id: "parent" },
        properties: { Name: { type: "title", title: [{ plain_text: "Task" }] } },
      } as NotionPage),
    ).toBe("Task")
  })

  it("renders rich text with annotations and keeps the plain text", () => {
    const items = [
      { type: "text", plain_text: "Bold", annotations: { bold: true }, text: { content: "Bold" } },
      { type: "text", plain_text: " link", href: "https://example.com" },
    ]
    expect(richTextPlain(items)).toBe("Bold link")
    expect(richTextMarkdown(items)).toBe("**Bold**[ link](https://example.com)")
  })

  it("summarizes blocks and parents", () => {
    const block = {
      object: "block",
      id: "b",
      type: "paragraph",
      parent: { type: "page_id", page_id: "p" },
      created_time: "",
      last_edited_time: "",
      has_children: false,
      in_trash: false,
      paragraph: { rich_text: [{ plain_text: "Text" }] },
    } as NotionBlock
    expect(blockSummary(block)).toBe("paragraph: Text")
    expect(parentOf({ type: "data_source_id", data_source_id: "ds" })).toEqual({
      type: "data_source_id",
      id: "ds",
    })
    expect(parentOf({ type: "workspace", workspace: true })).toEqual({
      type: "workspace",
      id: null,
    })
    expect(truncate("abcdef", 4)).toBe("abc…")
  })
})
