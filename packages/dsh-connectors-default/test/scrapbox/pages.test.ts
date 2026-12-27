import { describe, expect, it } from "vitest"
import { botSubject } from "../support/harness"
import {
  actionResult,
  approve,
  ask,
  failureOf,
  fieldsOf,
  outputOf,
  run,
  type ScrapboxSetup,
  scrapboxSetup,
  signal,
} from "./support/setup"

interface WriteData {
  readonly action: string
  readonly project: string
  readonly title: string
  readonly url: string
  readonly commitId: string
  readonly lines: { readonly added: number; readonly updated: number; readonly removed: number }
}

interface SnapshotShape {
  readonly previewId: string
  readonly pageId?: string
  readonly commitId?: string
  readonly approved: {
    readonly pageDelete: boolean
    readonly pagePreview?: {
      readonly title: string
      readonly persistent?: boolean
      readonly commitId?: string
      readonly lines: readonly { readonly id: string; readonly text: string }[]
    }
  }
}

function pageFor(setup: ScrapboxSetup, title: string) {
  const found = [...setup.fake.pages.values()].find(
    (page) => page.project === "help-jp" && page.title === title,
  )
  if (found === undefined) throw new Error(`no fake page ${title}`)
  return found
}

async function executeApproved(
  setup: ScrapboxSetup,
  name: string,
  args: Record<string, unknown>,
  snapshot: unknown,
) {
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const tool = setup.connector.tools.find((found) => found.name === name)
  if (tool === undefined) throw new Error(`no tool ${name}`)
  const opened = await setup.open(record, signal())
  const run = {
    connection: opened.connection,
    settings: { projects: "help-jp" },
    signal: signal(),
    trigger: { kind: "approval", approvedAt: 0, snapshot },
  } as never
  try {
    return await tool.execute(args as never, run)
  } finally {
    await opened.release()
  }
}

const previewPath = "/api/pages/v2/help-jp/page-edit-for-ai/preview"
const submitPath = "/api/pages/v2/help-jp/page-edit-for-ai/submit"

describe("creating a Cosense page", () => {
  it("asks with the new page and creates it only after approval", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const url = `${setup.fake.url}/help-jp/New_page`
    const action = await ask(setup, "create_page", {
      project: "help-jp",
      title: "New page",
      body: "Line one\nLine two",
    })
    expect(action.preview.title).toBe("Create this Cosense page?")
    expect(action.preview.body).toContain("+ New page")
    expect(action.preview.body).toContain("+ Line one")
    expect(action.preview.body).toContain("+ Line two")
    expect(fieldsOf(action)).toMatchObject({
      Project: "help-jp",
      Page: "New page",
      URL: url,
      Change: "new page, 3 lines",
    })
    const snapshot = action.snapshot as unknown as SnapshotShape
    expect(snapshot.approved.pagePreview).toMatchObject({
      title: "New page",
      persistent: false,
    })
    expect(snapshot.approved.pagePreview?.lines.map((line) => line.text)).toEqual([
      "New page",
      "Line one",
      "Line two",
    ])
    expect(setup.fake.pages.size).toBe(0)
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    const result = actionResult(done)
    expect(result.text).toContain('Created Cosense page "New page"')
    expect(result.text).toContain(url)
    const data = result.data as unknown as WriteData
    expect(data).toMatchObject({
      action: "create",
      project: "help-jp",
      title: "New page",
      url,
      lines: { added: 3, updated: 0, removed: 0 },
    })
    expect(data.commitId).toBeTypeOf("string")
    const page = pageFor(setup, "New page")
    expect(page.lines.map((line) => line.text)).toEqual(["New page", "Line one", "Line two"])
    for (const line of page.lines) expect(line.id).toMatch(/^[0-9a-f]{24}$/)
    expect(setup.fake.calls(previewPath)).toHaveLength(1)
    expect(setup.fake.calls(submitPath)).toHaveLength(1)
  })

  it("refuses a title that already has a page", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Existing", [])
    await expect(
      run(setup, "create_page", { project: "help-jp", title: "Existing" }),
    ).rejects.toThrow(/A page named "Existing" already exists in project "help-jp"/)
    expect(setup.fake.calls(previewPath)).toEqual([])
    expect(setup.fake.calls(submitPath)).toEqual([])
  })
})

describe("adding to a Cosense page", () => {
  it("appends lines at the end after approval", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one", "two"])
    const action = await ask(setup, "append_lines", {
      project: "help-jp",
      title: "Page",
      text: "three\nfour",
    })
    expect(action.preview.body).toContain("+ three")
    expect(action.preview.body).toContain("+ four")
    expect(fieldsOf(action)).toMatchObject({ Page: "Page", Change: "add 2 lines" })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "one", "two", "three", "four"])
    expect(actionResult(done).text).toContain('Added 2 lines to Cosense page "Page"')
  })

  it("inserts lines after the given line and shows the anchor", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one", "two"])
    const action = await ask(setup, "insert_lines", {
      project: "help-jp",
      title: "Page",
      after: 2,
      text: "inserted",
    })
    expect(action.preview.body).toContain("after: one")
    expect(action.preview.body).toContain("+ inserted")
    expect(fieldsOf(action)).toMatchObject({ Change: "insert 1 lines" })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "one", "inserted", "two"])
  })

  it("refuses an insert after a line that does not exist", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Page", ["one"])
    await expect(
      run(setup, "insert_lines", {
        project: "help-jp",
        title: "Page",
        after: 99,
        text: "x",
      }),
    ).rejects.toThrow(/after must be from 1 to 2/)
    expect(setup.fake.calls(previewPath)).toEqual([])
  })
})

describe("replacing the text of a Cosense page", () => {
  it("shows the changed lines and keeps the title", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["old one", "old two"])
    const action = await ask(setup, "replace_page_text", {
      project: "help-jp",
      title: "Page",
      body: "new one\nnew two",
    })
    expect(action.preview.body).toContain("- old one")
    expect(action.preview.body).toContain("+ new one")
    expect(action.preview.body).toContain("- old two")
    expect(action.preview.body).toContain("+ new two")
    expect(fieldsOf(action)).toMatchObject({ Change: "0 added, 2 changed, 0 removed" })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "new one", "new two"])
    expect(actionResult(done).text).toContain('Replaced the text of Cosense page "Page"')
  })

  it("clears the body when the body is empty", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["old"])
    const action = await ask(setup, "replace_page_text", {
      project: "help-jp",
      title: "Page",
      body: "",
    })
    expect(action.preview.body).toContain("- old")
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(page.lines.map((line) => line.text)).toEqual(["Page"])
  })

  it("does not ask when the text is already the same", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Page", ["one"])
    await expect(
      run(setup, "replace_page_text", {
        project: "help-jp",
        title: "Page",
        body: "one",
      }),
    ).rejects.toThrow(/already what you asked for/)
    expect(setup.fake.calls(previewPath)).toEqual([])
  })
})

describe("deleting a Cosense page", () => {
  it("warns that the delete cannot be undone and deletes after approval", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one", "two"])
    const action = await ask(setup, "delete_page", { project: "help-jp", title: "Page" })
    expect(action.preview.title).toBe("Delete this Cosense page?")
    expect(action.preview.body).toContain("cannot be undone")
    expect(fieldsOf(action)).toMatchObject({ Change: "delete the page (3 lines)" })
    expect((action.snapshot as unknown as SnapshotShape).approved.pageDelete).toBe(true)
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.pages.has(page.id)).toBe(false)
    expect(actionResult(done).text).toContain('Deleted Cosense page "Page"')
  })
})

describe("checking an approved change", () => {
  it("does not run when the page changed while it waited", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one"])
    const action = await ask(setup, "append_lines", {
      project: "help-jp",
      title: "Page",
      text: "two",
    })
    page.commitId = "commit-changed"
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("failed")
    expect(failureOf(done)).toMatch(/The page changed while the change waited/)
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "one"])
    expect(setup.fake.calls(submitPath)).toEqual([])
  })

  it("does not run when the page to create appeared while it waited", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const action = await ask(setup, "create_page", {
      project: "help-jp",
      title: "New page",
    })
    setup.fake.addPage("help-jp", "New page", [])
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("failed")
    expect(failureOf(done)).toMatch(/was created while the change waited/)
    expect(setup.fake.pages.size).toBe(1)
    expect(setup.fake.calls(submitPath)).toEqual([])
  })
})

describe("an approved preview that expired", () => {
  it("builds the preview again from the same changes and submits it", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one"])
    const action = await ask(setup, "append_lines", {
      project: "help-jp",
      title: "Page",
      text: "two",
    })
    setup.fake.expirePreviews()
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "one", "two"])
    expect(setup.fake.calls(previewPath)).toHaveLength(2)
    expect(setup.fake.calls(submitPath)).toHaveLength(2)
    expect(setup.ledger.list("b1")).toHaveLength(1)
  })

  it("does not submit a new preview that differs from the approved one", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one"])
    const action = await ask(setup, "append_lines", {
      project: "help-jp",
      title: "Page",
      text: "two",
    })
    setup.fake.expirePreviews()
    page.lines.push({
      id: "line-extra",
      text: "other",
      created: 1,
      updated: 1,
      userId: "user-ann",
    })
    page.commitId = "commit-changed"
    await expect(
      executeApproved(
        setup,
        "append_lines",
        { project: "help-jp", title: "Page", text: "two" },
        action.snapshot,
      ),
    ).rejects.toThrow(/differs from the one the user approved/)
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "one", "other"])
    expect(setup.fake.calls(submitPath)).toHaveLength(1)
  })

  it("does not delete a page that changed while the approved preview expired", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one"])
    const action = await ask(setup, "delete_page", { project: "help-jp", title: "Page" })
    setup.fake.expirePreviews()
    page.commitId = "commit-changed"
    await expect(
      executeApproved(setup, "delete_page", { project: "help-jp", title: "Page" }, action.snapshot),
    ).rejects.toThrow(/differs from the one the user approved/)
    expect(setup.fake.pages.has(page.id)).toBe(true)
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "one"])
  })

  it("says that Cosense no longer has the approved preview when the page is gone", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one"])
    const action = await ask(setup, "append_lines", {
      project: "help-jp",
      title: "Page",
      text: "two",
    })
    setup.fake.expirePreviews()
    setup.fake.pages.delete(page.id)
    await expect(
      executeApproved(
        setup,
        "append_lines",
        { project: "help-jp", title: "Page", text: "two" },
        action.snapshot,
      ),
    ).rejects.toThrow(/no longer has the approved preview/)
  })

  it("uses the approved snapshot, not the new arguments", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one"])
    const action = await ask(setup, "append_lines", {
      project: "help-jp",
      title: "Page",
      text: "two",
    })
    setup.fake.expirePreviews()
    const result = await executeApproved(
      setup,
      "append_lines",
      { project: "help-jp", title: "Page", text: "different" },
      action.snapshot,
    )
    expect(result.text).toContain("Added 1 lines")
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "one", "two"])
  })
})

describe("a write the owner allowed in advance", () => {
  it("runs without an approval and still uses a fresh preview", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    const page = setup.fake.addPage("help-jp", "Page", ["one"])
    await setup.permissions.set(botSubject("b1"), {
      connectorId: "scrapbox",
      tool: "append_lines",
      permission: "allow",
    })
    const output = outputOf(
      await run(setup, "append_lines", {
        project: "help-jp",
        title: "Page",
        text: "two",
      }),
    )
    expect(output.text).toContain('Added 1 lines to Cosense page "Page"')
    expect(page.lines.map((line) => line.text)).toEqual(["Page", "one", "two"])
    expect(setup.ledger.list("b1")).toEqual([])
    expect(setup.fake.calls(previewPath)).toHaveLength(1)
    expect(setup.fake.calls(submitPath)).toHaveLength(1)
  })
})
