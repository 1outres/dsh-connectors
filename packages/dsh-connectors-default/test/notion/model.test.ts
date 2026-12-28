import { describe, expect, it } from "vitest"
import { blockSummary, pageTitle, parentOf } from "../../src/notion/host/model/page"
import { renderPropertyValue, titleOfProperties } from "../../src/notion/host/model/properties"
import { richTextMarkdown, richTextPlain } from "../../src/notion/host/model/rich-text"
import { truncate } from "../../src/notion/host/model/text"
import { WATCHED_PAGES_PATTERN, watchedPagesOf } from "../../src/notion/host/model/watch"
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

describe("Notion watched pages", () => {
  const compact = "0123456789abcdef0123456789abcdef"
  const normalizedCompact = "01234567-89ab-cdef-0123-456789abcdef"
  const hyphenated = "11111111-2222-3333-4444-555555555555"

  it("reads page IDs and page URLs, normalizes them and keeps the order", () => {
    expect(
      watchedPagesOf(
        [
          compact,
          `https://www.notion.so/workspace/Page-title-${compact}`,
          `https://acme.notion.site/Another-${hyphenated}`,
          compact,
          `https://notion.so/${hyphenated}?pvs=4`,
        ].join("\n"),
      ),
    ).toEqual([normalizedCompact, hyphenated])
  })

  it("refuses entries that are not page IDs or Notion page URLs", () => {
    expect(() => watchedPagesOf("not-a-page")).toThrow("is not a Notion page ID or page URL")
    expect(() => watchedPagesOf("https://example.com/page")).toThrow(
      "is not a Notion page ID or page URL",
    )
    expect(() => watchedPagesOf(`http://www.notion.so/${compact}`)).toThrow(
      "is not a Notion page ID or page URL",
    )
    expect(() => watchedPagesOf("https://www.notion.so/workspace/no-id")).toThrow(
      "is not a Notion page ID or page URL",
    )
    expect(watchedPagesOf("")).toEqual([])
    expect(watchedPagesOf(3)).toEqual([])
  })

  it("validates the whole setting with the same formats", () => {
    const pattern = new RegExp(WATCHED_PAGES_PATTERN, "u")
    expect(pattern.test(`${compact}, ${hyphenated}`)).toBe(true)
    expect(pattern.test(`https://www.notion.so/workspace/Page-title-${compact}`)).toBe(true)
    expect(pattern.test(`https://acme.notion.site/Another-${hyphenated}`)).toBe(true)
    expect(pattern.test("not-a-page")).toBe(false)
    expect(pattern.test("https://example.com/page")).toBe(false)
    expect(pattern.test(`https://www.notion.so/workspace/no-id`)).toBe(false)
    expect(pattern.test("0123456789abcdef")).toBe(false)
  })
})
