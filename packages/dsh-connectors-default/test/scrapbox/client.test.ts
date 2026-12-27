import { describe, expect, it } from "vitest"
import { ScrapboxError } from "../../src/scrapbox/host/scrapbox/failure"
import { ANN, BOB } from "./support/fake-cosense"
import { openAccess, providerSetup, signal } from "./support/setup"

describe("the Cosense client", () => {
  it("reads the account and the projects the account belongs to", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    const me = await access.client.me(signal())
    expect(me).toMatchObject({
      isGuest: false,
      id: ANN.id,
      name: ANN.name,
      displayName: ANN.displayName,
      email: ANN.email,
    })
    const projects = await access.client.projects(signal())
    expect(projects.map((project) => project.name).sort()).toEqual(["help-jp", "private"])
    expect(access.me.id).toBe(ANN.id)
    expect(access.server).toBe(setup.fake.url)
  })

  it("reads a page with its lines, links, icons and files", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    const page = setup.fake.addPage("help-jp", "Cosenseの使い方", [
      "ライン1",
      "ライン2 [リンク]",
      "[Bob.icon]",
      "[https://scrapbox.io/files/aaaaaaaaaaaaaaaaaaaaaaaa]",
    ])
    const read = await access.client.page("help-jp", "Cosenseの使い方", signal())
    expect(read).toMatchObject({
      id: page.id,
      title: "Cosenseの使い方",
      commitId: page.commitId,
      persistent: true,
      links: ["リンク", "Bob"],
      icons: ["Bob"],
      files: ["aaaaaaaaaaaaaaaaaaaaaaaa"],
    })
    expect(read?.lines.map((line) => line.text)).toEqual([
      "Cosenseの使い方",
      "ライン1",
      "ライン2 [リンク]",
      "[Bob.icon]",
      "[https://scrapbox.io/files/aaaaaaaaaaaaaaaaaaaaaaaa]",
    ])
  })

  it("reads titles with spaces and reserved URL characters", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    setup.fake.addPage("help-jp", "A/B? C#", ["本文"])
    const read = await access.client.page("help-jp", "A/B? C#", signal())
    expect(read?.title).toBe("A/B? C#")
  })

  it("returns undefined for a missing page in a public or a private project", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    expect(await access.client.page("help-jp", "No such page", signal())).toBeUndefined()
    expect(await access.client.page("private", "No such page", signal())).toBeUndefined()
  })

  it("follows a renamed page from its old title", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    const page = setup.fake.addPage("help-jp", "Old title", ["本文"])
    page.title = "New title"
    page.lines = page.lines.map((line, index) =>
      index === 0 ? { ...line, text: "New title" } : line,
    )
    setup.fake.renames.set("help-jp\u0000old_title", page.id)
    const read = await access.client.page("help-jp", "Old title", signal())
    expect(read?.title).toBe("New title")
  })

  it("says the account cannot read a private project it does not belong to", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    setup.fake.addProject({ name: "bob-private", publicVisible: false, members: [BOB.id] })
    await expect(access.client.page("bob-private", "No such page", signal())).rejects.toMatchObject(
      {
        failure: { kind: "forbidden", status: 403 },
      },
    )
  })

  it("lists pages with sort, limit and skip", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    setup.fake.addPage("help-jp", "First", [], { updated: 100 })
    setup.fake.addPage("help-jp", "Second", [], { updated: 300 })
    setup.fake.addPage("help-jp", "Third", [], { updated: 200 })
    const first = await access.client.pages(
      "help-jp",
      { sort: "updated", limit: 2, skip: 0 },
      signal(),
    )
    expect(first.count).toBe(3)
    expect(first.pages.map((page) => page.title)).toEqual(["Second", "Third"])
    const next = await access.client.pages(
      "help-jp",
      { sort: "updated", limit: 2, skip: 2 },
      signal(),
    )
    expect(next.pages.map((page) => page.title)).toEqual(["First"])
  })

  it("searches titles and lines, with all or any words", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    setup.fake.addPage("help-jp", "Alpha", ["apple banana", "other"])
    setup.fake.addPage("help-jp", "Beta", ["apple", "cherry"])
    setup.fake.addPage("help-jp", "Gamma", ["durian"])
    const lines = await access.client.search(
      "help-jp",
      { query: "apple", field: "lines", any: false, sort: "pageRank", limit: 10 },
      signal(),
    )
    expect(lines.count).toBe(2)
    expect(lines.pages.map((page) => page.title).sort()).toEqual(["Alpha", "Beta"])
    const title = await access.client.search(
      "help-jp",
      { query: "Alpha", field: "title", any: false, sort: "pageRank", limit: 10 },
      signal(),
    )
    expect(title.pages.map((page) => page.title)).toEqual(["Alpha"])
    const any = await access.client.search(
      "help-jp",
      { query: "banana cherry", field: "lines", any: true, sort: "pageRank", limit: 10 },
      signal(),
    )
    expect(any.pages.map((page) => page.title).sort()).toEqual(["Alpha", "Beta"])
  })

  it("reads 1-hop and 2-hop related pages with pagination", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    setup.fake.addPage("help-jp", "Target", [])
    setup.fake.addPage("help-jp", "Linker", ["[Target]"])
    setup.fake.addPage("help-jp", "Second", ["[Linker]"])
    setup.fake.addPage("help-jp", "Linker2", ["[Target]"])
    setup.fake.addPage("help-jp", "Linker3", ["[Target]"])
    const one = await access.client.related("help-jp", "Target", 1, { limit: 10 }, signal())
    expect(one.pages.map((page) => page.title).sort()).toEqual(["Linker", "Linker2", "Linker3"])
    const two = await access.client.related("help-jp", "Target", 2, { limit: 10 }, signal())
    expect(two.pages.map((page) => page.title)).toEqual(["Second"])
    const page = await access.client.related("help-jp", "Target", 1, { limit: 1 }, signal())
    expect(page.pages).toHaveLength(1)
    expect(page.pagination.hasNext).toBe(true)
    const next = await access.client.related(
      "help-jp",
      "Target",
      1,
      {
        limit: 1,
        ...(page.pagination.nextId === null ? {} : { cursor: page.pagination.nextId }),
      },
      signal(),
    )
    expect(next.pages).toHaveLength(1)
    expect(next.pages[0]?.id).not.toBe(page.pages[0]?.id)
  })

  it("turns an unexpected shape into a ScrapboxError", async () => {
    const setup = await providerSetup()
    await setup.connect()
    const { access } = await openAccess(setup)
    setup.fake.fail("/api/projects", { status: 200, body: '{"projects":"no"}' })
    await expect(access.client.projects(signal())).rejects.toBeInstanceOf(ScrapboxError)
  })
})
