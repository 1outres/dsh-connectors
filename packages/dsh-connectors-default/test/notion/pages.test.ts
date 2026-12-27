import { describe, expect, it } from "vitest"
import { approve, ask, failureOf, fieldsOf, notionSetup, run } from "./support/setup"

const title = (text: string) => ({ title: [{ text: { content: text } }] })

function parentPage(
  setup: Awaited<ReturnType<typeof notionSetup>>,
  id = "parent-1",
  name = "Parent",
) {
  return setup.fake.addPage({
    id,
    title: name,
    parent: { type: "workspace", workspace: true },
    markdown: "Parent body",
  })
}

function source(setup: Awaited<ReturnType<typeof notionSetup>>) {
  return setup.fake.addDataSource({
    id: "ds-1",
    title: "Tasks",
    properties: {
      Name: { id: "title", type: "title" },
      Status: { id: "st", type: "status", options: ["Open", "Done"] },
    },
  })
}

async function succeeded(action: Awaited<ReturnType<typeof ask>>) {
  if (action.status.state !== "succeeded") {
    throw new Error(`action did not succeed: ${JSON.stringify(action.status)}`)
  }
  return action
}

describe("changing Notion pages", () => {
  it("creates a page under a page after approval and shows its preview", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const parent = parentPage(setup)
    const body = `# New page\n\n${"x".repeat(3000)}`
    const action = await ask(setup, "create_page", {
      parent_page_id: parent.id,
      title: "New page",
      markdown: body,
    })
    expect(action.preview.title).toBe("Create a Notion page?")
    expect(fieldsOf(action)).toMatchObject({
      Parent: "page: Parent",
      Title: "New page",
      Content: `${body.length} characters`,
    })
    expect(action.preview.body).toContain("more characters")
    expect(setup.fake.calls("/v1/pages").filter((call) => call.method === "POST")).toEqual([])
    const done = await succeeded(await approve(setup, action.id))
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      title: "New page",
      parent: { type: "page_id", id: parent.id },
    })
    const created = [...setup.fake.pages.values()].find((page) => page.id !== parent.id)
    expect(created).toMatchObject({ markdown: body })
    expect(setup.fake.calls("/v1/pages").filter((call) => call.method === "POST")).toHaveLength(1)
  })

  it("creates a page in a data source with properties", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const ds = source(setup)
    const action = await ask(setup, "create_page", {
      parent_data_source_id: ds.id,
      properties: { Name: title("Task"), Status: { status: { name: "Open" } } },
    })
    expect(fieldsOf(action)).toMatchObject({
      Parent: "data source: Tasks",
      Properties: "Name=Task; Status=Open",
    })
    await succeeded(await approve(setup, action.id))
    const created = [...setup.fake.pages.values()].at(-1)
    expect(created?.parent).toEqual({ type: "data_source_id", data_source_id: ds.id })
    expect(created?.properties.Name).toBeDefined()
  })

  it("updates properties and refuses when the page changed since approval", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const ds = source(setup)
    const page = setup.fake.addPage({
      title: "Task",
      parent: { type: "data_source_id", data_source_id: ds.id },
      properties: { Name: title("Task"), Status: { status: { name: "Open" } } },
    })
    const action = await ask(setup, "update_properties", {
      page_id: page.id,
      properties: { Status: { status: { name: "Done" } } },
    })
    expect(fieldsOf(action)).toMatchObject({
      "Current Status": "Open",
      "New Status": "Done",
    })
    await succeeded(await approve(setup, action.id))
    expect(await run(setup, "get_page_properties", { page_id: page.id })).toMatchObject({
      data: { result: { properties: { Status: "Done" } } },
    })

    const second = await ask(setup, "update_properties", {
      page_id: page.id,
      properties: { Status: { status: { name: "Open" } } },
    })
    setup.fake.advance(60_000)
    const changed = setup.fake.pages.get(page.id)
    if (changed === undefined) throw new Error("no page")
    changed.lastEditedTime = new Date(setup.fake.now).toISOString()
    const rejected = await approve(setup, second.id)
    expect(failureOf(rejected)).toContain("changed since it was shown")
  })

  it("appends and replaces page content", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const page = parentPage(setup)
    const append = await ask(setup, "append_blocks", {
      page_id: page.id,
      markdown: "Added at the end",
      position: "end",
    })
    expect(fieldsOf(append)).toMatchObject({ Position: "end" })
    await succeeded(await approve(setup, append.id))
    expect(page.markdown).toContain("Added at the end")

    const replace = await ask(setup, "update_content", {
      page_id: page.id,
      edits: [{ old_str: "Parent body", new_str: "Changed body" }],
    })
    expect(fieldsOf(replace)).toMatchObject({ "Old 1": "Parent body", "New 1": "Changed body" })
    await succeeded(await approve(setup, replace.id))
    expect(page.markdown).toContain("Changed body")
    expect(page.markdown).not.toContain("Parent body")
  })

  it("updates the text and checked state of a block and deletes a block", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const page = parentPage(setup)
    const block = setup.fake.addBlock({
      parentId: page.id,
      type: "to_do",
      text: "Old task",
      checked: false,
    })
    const update = await ask(setup, "update_block", {
      block_id: block.id,
      text: "New task",
      checked: true,
    })
    expect(fieldsOf(update)).toMatchObject({
      "Current text": "Old task",
      "New text": "New task",
      "Current checked": "false",
      "New checked": "true",
    })
    await succeeded(await approve(setup, update.id))
    expect(block.content).toMatchObject({ checked: true })
    expect(update.preview.title).toBe("Change this Notion block?")

    const remove = await ask(setup, "delete_block", { block_id: block.id })
    expect(fieldsOf(remove)).toMatchObject({ Block: expect.stringContaining(block.id) })
    await succeeded(await approve(setup, remove.id))
    expect(block.inTrash).toBe(true)
  })

  it("moves a page to the trash and restores it after approval", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const page = parentPage(setup)
    const archive = await ask(setup, "archive_page", { page_id: page.id })
    expect(archive.preview.title).toBe("Move this Notion page to the trash?")
    await succeeded(await approve(setup, archive.id))
    expect(page.inTrash).toBe(true)
    const restore = await ask(setup, "restore_page", { page_id: page.id })
    expect(restore.preview.title).toBe("Restore this Notion page?")
    await succeeded(await approve(setup, restore.id))
    expect(page.inTrash).toBe(false)
  })

  it("adds a comment to a page and a discussion", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const page = parentPage(setup)
    const action = await ask(setup, "add_comment", {
      page_id: page.id,
      markdown: "Looks good",
    })
    expect(action.preview.body).toBe("Looks good")
    expect(fieldsOf(action)).toMatchObject({
      "Visible to": "everyone who can see the target",
    })
    await succeeded(await approve(setup, action.id))
    const comment = [...setup.fake.comments.values()][0]
    expect(comment?.richText.map((item) => item.plain_text).join("")).toBe("Looks good")

    const reply = await ask(setup, "add_comment", {
      discussion_id: comment?.discussionId,
      markdown: "Reply",
    })
    await succeeded(await approve(setup, reply.id))
    expect([...setup.fake.comments.values()]).toHaveLength(2)
  })
})
