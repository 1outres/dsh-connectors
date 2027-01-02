import { describe, expect, it } from "vitest"
import { createEntriesHandlers } from "../src/host/remote/entries"
import { addCatalogEntry, emptyValues, entrySetup } from "./support/hub"

const owner = { kind: "owner" }
const guest = { kind: "guest" }

function setup(options: Parameters<typeof entrySetup>[0] = {}) {
  const s = entrySetup(options)
  const handlers = createEntriesHandlers({
    hub: s.hub,
    insight: s.fixture.runtime.insight,
    choices: s.fixture.runtime.choices,
  })
  return { ...s, handlers }
}

describe("the entries Remote", () => {
  it("answers only the owner", async () => {
    const s = setup()
    expect(() => s.handlers.overview(guest)).toThrow(/only the owner/)
    expect(() => s.handlers.page(undefined, { kind: "global", targetKind: "bot" })).toThrow(
      /only the owner/,
    )
    await expect(s.handlers.removeEntry(guest, "e1")).rejects.toThrow(/only the owner/)
  })

  it("refuses unknown fields and malformed input", async () => {
    const s = setup()
    expect(() => s.handlers.page(owner, { kind: "global", targetKind: "bot", extra: 1 })).toThrow(
      /not valid/,
    )
    await expect(
      s.handlers.addEntry(owner, {
        source: { id: "catalog", input: { connector: "wiki" } },
        scope: { kind: "global" },
        accounts: [],
        settings: {},
        permissions: { search: "maybe" },
      }),
    ).rejects.toThrow(/not valid/)
    await expect(
      s.handlers.editEntry(owner, { kind: "global", targetKind: "bot" }, "e1", {
        kind: "switch",
        on: true,
        when: "now",
      }),
    ).rejects.toThrow(/not valid/)
  })

  it("adds an entry and reads it back on its page", async () => {
    const s = setup()
    const result = await s.handlers.addEntry(owner, {
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "target", target: { kind: "bot", id: "b1" } },
      accounts: [],
      settings: { mode: false },
      permissions: { edit: "ask" },
    })
    expect(result).toEqual({ ok: true, entryId: "entry-1" })
    const page = s.handlers.page(owner, { kind: "target", target: { kind: "bot", id: "b1" } })()
    expect(page.entries.map((entry) => [entry.id, entry.values.settings])).toEqual([
      ["entry-1", { mode: false }],
    ])
  })

  it("explains a refused entry", async () => {
    const s = setup()
    await addCatalogEntry(s, "wiki")
    const result = await s.handlers.addEntry(owner, {
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "target", target: { kind: "bot", id: "b1" } },
      accounts: [],
      settings: {},
      permissions: {},
    })
    expect(result).toEqual({
      ok: false,
      problem: {
        en: "wiki is already added where it would be seen: bot b1.",
        ja: "wikiは、見える範囲にもう足してあります（bot b1）。",
      },
    })
  })

  it("routes a switch on the global page to the initial state", async () => {
    const s = setup()
    const wiki = await addCatalogEntry(s, "wiki")
    const result = await s.handlers.editEntry(
      owner,
      { kind: "global", targetKind: "bot" },
      wiki.id,
      {
        kind: "switch",
        on: true,
      },
    )
    expect(result).toEqual({ ok: true, entryId: wiki.id })
    expect(s.hub.entries.get(wiki.id)?.initially).toEqual({ bot: true })
  })

  it("routes a switch on a target page to an override, and back to the global value", async () => {
    const s = setup()
    const wiki = await addCatalogEntry(s, "wiki", { kind: "global" }, { base: emptyValues() })
    const subject = { kind: "target", target: { kind: "bot", id: "b1" } }
    await s.handlers.editEntry(owner, subject, wiki.id, { kind: "switch", on: true })
    expect(s.hub.entries.override(s.bot1, wiki.id)).toEqual({ enabled: true })
    await s.handlers.editEntry(owner, subject, wiki.id, { kind: "switch-reset" })
    expect(s.hub.entries.override(s.bot1, wiki.id)).toBeUndefined()
  })

  it("says why a per-account permission cannot be set for every target", async () => {
    const s = setup()
    const wiki = await addCatalogEntry(s, "wiki")
    const result = await s.handlers.editEntry(
      owner,
      { kind: "global", targetKind: "bot" },
      wiki.id,
      { kind: "permission", tool: "edit", account: "conn-1", permission: "allow" },
    )
    expect(result.ok).toBe(false)
  })

  it("removes an entry once and then reports it gone", async () => {
    const s = setup()
    const wiki = await addCatalogEntry(s, "wiki")
    expect(await s.handlers.removeEntry(owner, wiki.id)).toEqual({ ok: true, entryId: wiki.id })
    expect(await s.handlers.removeEntry(owner, wiki.id)).toMatchObject({ ok: false })
  })

  it("grants only a consent that is waiting", async () => {
    const s = setup()
    const wiki = await addCatalogEntry(s, "wiki")
    expect(await s.handlers.grantConsent(owner, wiki.id, "abc")).toMatchObject({ ok: false })
    s.fixture.runtime.consents.request({
      entryId: wiki.id,
      digest: "abc",
      argv: ["node", "server.js"],
      cwd: "/work",
      envKeys: [],
    })
    expect(await s.handlers.grantConsent(owner, wiki.id, "abc")).toEqual({
      ok: true,
      entryId: wiki.id,
    })
    expect(s.hub.consents.granted(wiki.id, "abc")).toBe(true)
  })

  it("tells a page reader about changes", async () => {
    const s = setup()
    let changes = 0
    const off = s.handlers.subscribe(() => {
      changes++
    })
    await addCatalogEntry(s, "wiki")
    off()
    await addCatalogEntry(s, "other")
    expect(changes).toBeGreaterThan(0)
    const seen = changes
    await s.hub.entries.remove("entry-1")
    expect(changes).toBe(seen)
  })

  it("keeps two quick permission edits that start from the same old override", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let reached: () => void = () => {}
    const reachedPromise = new Promise<void>((resolve) => {
      reached = resolve
    })
    let firstPut = true
    const s = setup({
      wrapRepository: (repository) => ({
        ...repository,
        async putOverride(target, entryId, override) {
          if (firstPut) {
            firstPut = false
            reached()
            await gate
          }
          await repository.putOverride(target, entryId, override)
        },
      }),
    })
    const wiki = await addCatalogEntry(s, "wiki")
    const subject = { kind: "target", target: { kind: "bot", id: "b1" } }
    const first = s.handlers.editEntry(owner, subject, wiki.id, {
      kind: "permission",
      tool: "search",
      permission: "ask",
    })
    await reachedPromise
    const second = s.handlers.editEntry(owner, subject, wiki.id, {
      kind: "permission",
      tool: "edit",
      permission: "allow",
    })
    release()
    expect(await Promise.all([first, second])).toEqual([
      { ok: true, entryId: wiki.id },
      { ok: true, entryId: wiki.id },
    ])
    expect(s.hub.entries.override(s.bot1, wiki.id)?.permissions).toEqual({
      search: { permission: "ask" },
      edit: { permission: "allow" },
    })
  })

  it("runs the next edit after a failed one", async () => {
    let fail = true
    const s = setup({
      wrapRepository: (repository) => ({
        ...repository,
        async putOverride(target, entryId, override) {
          if (fail) {
            fail = false
            throw new Error("the store is busy")
          }
          await repository.putOverride(target, entryId, override)
        },
      }),
    })
    const wiki = await addCatalogEntry(s, "wiki")
    const subject = { kind: "target", target: { kind: "bot", id: "b1" } }
    await expect(
      s.handlers.editEntry(owner, subject, wiki.id, {
        kind: "permission",
        tool: "search",
        permission: "ask",
      }),
    ).rejects.toThrow(/the store is busy/)
    await expect(
      s.handlers.editEntry(owner, subject, wiki.id, {
        kind: "permission",
        tool: "edit",
        permission: "allow",
      }),
    ).resolves.toEqual({ ok: true, entryId: wiki.id })
    expect(s.hub.entries.override(s.bot1, wiki.id)?.permissions).toEqual({
      edit: { permission: "allow" },
    })
  })
})
