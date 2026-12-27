import { describe, expect, it } from "vitest"
import {
  appendChanges,
  bodyLines,
  changeCounts,
  computeChanges,
  insertAfterChanges,
  newPageChanges,
  replaceBodyChanges,
  textLines,
} from "../../src/scrapbox/host/model/changes"
import {
  approvedOf,
  previewOfSnapshot,
  sameApprovedPreview,
  type WriteSnapshot,
} from "../../src/scrapbox/host/model/snapshot"
import {
  encodeTitle,
  pageUrl,
  projectsOf,
  sameTitle,
  titleLc,
  titleOf,
} from "../../src/scrapbox/host/model/titles"
import type { ScrapboxLine, ScrapboxPreview } from "../../src/scrapbox/host/scrapbox/answers"

const newId = (() => {
  let serial = 0
  return () => {
    serial += 1
    return serial.toString(16).padStart(24, "0")
  }
})()

const lines = (...texts: readonly string[]): ScrapboxLine[] =>
  texts.map((text, index) => ({ id: `line-${index}`, text }))

const previewOf = (
  value: Partial<ScrapboxPreview> & Pick<ScrapboxPreview, "previewId" | "expireAt">,
): ScrapboxPreview => ({
  previewId: value.previewId,
  expireAt: value.expireAt,
  ...(value.pagePreview === undefined ? {} : { pagePreview: value.pagePreview }),
  ...(value.pageDelete === undefined ? {} : { pageDelete: value.pageDelete }),
})

const snapshotOf = (
  approved: ReturnType<typeof approvedOf>,
  action: WriteSnapshot["action"],
): WriteSnapshot => ({
  version: 1,
  action,
  project: "help-jp",
  title: "Page",
  url: "https://scrapbox.io/help-jp/Page",
  ...(action === "create" ? {} : { pageId: "page-1", commitId: "commit-1" }),
  changes: [],
  previewId: "preview-1",
  expireAt: "2026-12-01T00:05:00.000Z",
  approved,
  counts:
    action === "delete"
      ? { added: 0, updated: 0, removed: 1 }
      : { added: 1, updated: 0, removed: 0 },
  body: "+ Page",
})

describe("the Cosense titles", () => {
  it("normalizes titles and encodes them for the URL", () => {
    expect(titleLc("Hello World")).toBe("hello_world")
    expect(sameTitle("Hello World", "hello_world")).toBe(true)
    expect(sameTitle("one two", "one_word")).toBe(false)
    expect(encodeTitle("A/B? C#")).toBe("A%2FB%3F_C%23")
    expect(pageUrl("https://scrapbox.io/", "help-jp", "A B")).toBe(
      "https://scrapbox.io/help-jp/A_B",
    )
    expect(titleOf("  Page  ")).toBe("Page")
    expect(() => titleOf("   ")).toThrow(/must not be blank/)
    expect(() => titleOf("a\nb")).toThrow(/single line/)
    expect(projectsOf("help-jp, my-project\nprivate")).toEqual(["help-jp", "my-project", "private"])
    expect(projectsOf(3)).toEqual([])
  })
})

describe("the Cosense line changes", () => {
  it("removes an unchanged line from the changes and keeps its id", () => {
    const changes = computeChanges(
      lines("title", "one", "two"),
      ["title", "one", "three", "two"],
      newId,
    )
    expect(changes).toHaveLength(1)
    expect(changes[0]).toMatchObject({
      _insert: "line-2",
      lines: { text: "three" },
    })
    expect((changes[0] as { readonly lines: { readonly id: string } }).lines.id).toMatch(
      /^[0-9a-f]{24}$/,
    )
    expect(computeChanges(lines("title"), ["title"], newId)).toEqual([])
  })

  it("pairs a changed line into an update and removes the rest", () => {
    const changes = computeChanges(lines("title", "one", "two"), ["title", "changed"], newId)
    expect(changes).toEqual([
      { _update: "line-1", lines: { text: "changed" } },
      { _delete: "line-2" },
    ])
  })

  it("builds changes for a new page, an append and an insert", () => {
    const created = newPageChanges("Title", ["one", "two"], newId)
    expect(created).toHaveLength(3)
    expect(created.every((change) => "_insert" in change && change._insert === "_end")).toBe(true)
    const appended = appendChanges(["one"], newId)
    expect(appended).toEqual([
      { _insert: "_end", lines: { id: expect.stringMatching(/^[0-9a-f]{24}$/), text: "one" } },
    ])
    expect(insertAfterChanges(lines("title", "one", "two"), 1, ["inserted"], newId)).toEqual([
      {
        _insert: "line-1",
        lines: { id: expect.stringMatching(/^[0-9a-f]{24}$/), text: "inserted" },
      },
    ])
    expect(insertAfterChanges(lines("title", "one"), 2, ["end"], newId)).toEqual([
      { _insert: "_end", lines: { id: expect.stringMatching(/^[0-9a-f]{24}$/), text: "end" } },
    ])
    expect(() => insertAfterChanges(lines("title"), 2, ["x"], newId)).toThrow(/after must be/)
  })

  it("replaces the body but keeps the title line", () => {
    const changes = replaceBodyChanges(lines("title", "old"), ["new"], newId)
    expect(changes).toEqual([{ _update: "line-1", lines: { text: "new" } }])
    expect(changeCounts(changes)).toEqual({ added: 0, updated: 1, removed: 0 })
  })

  it("splits body and text lines", () => {
    expect(bodyLines(undefined)).toEqual([])
    expect(bodyLines("")).toEqual([])
    expect(bodyLines("one\r\ntwo\nthree")).toEqual(["one", "two", "three"])
    expect(textLines("")).toEqual([""])
    expect(textLines("one\n\ntwo")).toEqual(["one", "", "two"])
  })
})

describe("the Cosense write snapshot", () => {
  it("takes a page preview and compares it by the title, commit, lines and deletion", () => {
    const page = {
      title: "Page",
      commitId: "commit-1",
      persistent: true,
      lines: [{ id: "line-0", text: "Page" }],
    }
    const preview = previewOf({ previewId: "p1", expireAt: "e1", pagePreview: page })
    const approved = approvedOf(preview)
    expect(approved).toEqual({
      pageDelete: false,
      pagePreview: {
        title: "Page",
        commitId: "commit-1",
        persistent: true,
        lines: [{ id: "line-0", text: "Page" }],
      },
    })
    expect(sameApprovedPreview(approved, approved, "append")).toBe(true)
    const changed = approvedOf(
      previewOf({
        previewId: "p2",
        expireAt: "e2",
        pagePreview: { ...page, lines: [{ id: "line-0", text: "Other" }] },
      }),
    )
    expect(sameApprovedPreview(approved, changed, "append")).toBe(false)
    const otherCommit = approvedOf(
      previewOf({
        previewId: "p3",
        expireAt: "e3",
        pagePreview: { ...page, commitId: "commit-2" },
      }),
    )
    expect(sameApprovedPreview(approved, otherCommit, "append")).toBe(false)
    expect(sameApprovedPreview(approved, otherCommit, "create")).toBe(true)
  })

  it("takes a deleted page and compares the deletion", () => {
    const deleted = approvedOf(previewOf({ previewId: "p1", expireAt: "e1", pageDelete: true }))
    expect(deleted).toEqual({ pageDelete: true })
    expect(sameApprovedPreview(deleted, deleted, "delete")).toBe(true)
    const kept = approvedOf(
      previewOf({ previewId: "p2", expireAt: "e2", pagePreview: { title: "Page", lines: [] } }),
    )
    expect(sameApprovedPreview(deleted, kept, "delete")).toBe(false)
  })

  it("derives a missing preview title from the first line", () => {
    const approved = approvedOf(
      previewOf({
        previewId: "p1",
        expireAt: "e1",
        pagePreview: { persistent: false, lines: [{ id: "line-0", text: "New page" }] },
      }),
    )
    expect(approved.pagePreview?.title).toBe("New page")
  })

  it("builds the approval preview from the snapshot", () => {
    const approved = approvedOf(previewOf({ previewId: "p1", expireAt: "e1", pageDelete: true }))
    const snapshot = snapshotOf(approved, "delete")
    const preview = previewOfSnapshot(snapshot)
    expect(preview.title).toBe("Delete this Cosense page?")
    expect(preview.fields).toEqual([
      { label: "Project", value: "help-jp" },
      { label: "Page", value: "Page" },
      { label: "URL", value: "https://scrapbox.io/help-jp/Page" },
      { label: "Change", value: "delete the page (1 lines)" },
    ])
    expect(preview.body).toBe("+ Page")
  })
})
