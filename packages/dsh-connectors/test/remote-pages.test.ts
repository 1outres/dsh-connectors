import { describe, expect, it } from "vitest"
import { defineSource } from "../src/contract"
import { overviewOf, pageOf } from "../src/host/remote/pages"
import {
  addCatalogEntry,
  connector,
  emptyValues,
  entrySetup,
  targetKind,
  tool,
} from "./support/hub"

function setup() {
  const s = entrySetup()
  s.hub.registerConnector(
    connector("desktop", { requires: { targetKinds: ["workspace"] }, tools: [tool("click")] }),
  )
  const deps = { hub: s.hub, insight: s.fixture.runtime.insight }
  return { ...s, deps }
}

describe("the overview", () => {
  it("lists the target kinds, the targets and the sources", () => {
    const s = setup()
    expect(overviewOf(s.deps)).toEqual({
      kinds: [{ id: "bot", name: { en: "bot" }, ownsScope: true }],
      targets: [s.bot1, s.bot2],
      sources: [
        {
          id: "catalog",
          label: { en: "Connector", ja: "コネクター" },
          description: {
            en: "Add a connector from the catalog.",
            ja: "登録されたコネクターから足す。",
          },
          icon: { kind: "builtin", name: "connector" },
        },
      ],
    })
  })
})

describe("the global page", () => {
  it("shows global entries with the switch of the page's target kind", async () => {
    const s = setup()
    await addCatalogEntry(
      s,
      "wiki",
      { kind: "global" },
      {
        initially: { bot: true },
        base: emptyValues({ permissions: { edit: "ask" } }),
      },
    )
    await addCatalogEntry(s, "other", { kind: "target", target: s.bot1 })
    const page = pageOf(s.deps, { kind: "global", targetKind: "bot" })
    expect(page.entries).toHaveLength(1)
    const [wiki] = page.entries
    expect(wiki).toMatchObject({
      source: "catalog",
      connector: "wiki",
      switch: { on: true, overridden: true },
      blocks: [],
      active: true,
      values: {
        accounts: [],
        settings: { mode: true },
        permissions: { search: "ask", edit: "ask" },
      },
      consents: [],
    })
    expect(wiki?.state).toEqual({
      kind: "built",
      definition: expect.objectContaining({
        id: "wiki",
        tools: [
          {
            name: "search",
            toolName: "wiki_search",
            description: "The search tool.",
            permission: "ask",
            readOnly: false,
          },
          {
            name: "edit",
            toolName: "wiki_edit",
            description: "The edit tool.",
            permission: "disallow",
            readOnly: false,
          },
        ],
      }),
    })
    expect(page.catalog.map((choice) => [choice.id, choice.state.kind])).toEqual([
      ["desktop", "unmet"],
      ["other", "added-elsewhere"],
      ["wiki", "added"],
    ])
  })

  it("refuses a target kind nobody registered", () => {
    const s = setup()
    expect(() => pageOf(s.deps, { kind: "global", targetKind: "robot" })).toThrow(/robot/)
  })
})

describe("a target page", () => {
  it("shows what the target sees, with overrides, effective values and readiness", async () => {
    const s = setup()
    const wiki = await addCatalogEntry(s, "wiki")
    await addCatalogEntry(s, "other", { kind: "target", target: s.bot2 })
    await s.hub.entries.setOverride(s.bot1, wiki.id, { enabled: true, settings: { mode: false } })
    const page = pageOf(s.deps, { kind: "target", target: { kind: "bot", id: "b1" } })
    expect(page.target).toEqual(s.bot1)
    expect(page.entries.map((entry) => entry.connector)).toEqual(["wiki"])
    expect(page.entries[0]).toMatchObject({
      switch: { on: true, overridden: true },
      override: { enabled: true, settings: { mode: false } },
      values: { settings: { mode: false } },
      readiness: { state: "ready" },
    })
  })

  it("adds the source's summary of the input", async () => {
    const s = setup()
    s.hub.registerSource(
      defineSource<{ readonly url: string }, null>({
        id: "web",
        label: { en: "Web" },
        description: { en: "A web tool." },
        icon: { kind: "builtin", name: "globe" },
        parseInput: (raw) =>
          typeof raw === "object" && raw !== null && "url" in raw && typeof raw.url === "string"
            ? { ok: true, value: { url: raw.url } }
            : { ok: false, problem: { en: "no url" } },
        parseState: () => ({ ok: true, value: null }),
        initialState: () => null,
        reviseState: () => null,
        connectorOf: () => "web",
        summary: (input) => input.url,
        build: () => ({ kind: "definition", definition: connector("web") }),
      }),
    )
    await s.hub.entries.add({
      source: { id: "web", input: { url: "https://example.com/mcp" } },
      scope: { kind: "target", target: s.bot1 },
      base: emptyValues(),
    })
    const page = pageOf(s.deps, { kind: "target", target: s.bot1 })
    expect(page.entries[0]?.summary).toBe("https://example.com/mcp")
  })

  it("checks the catalog against the target's capabilities", () => {
    const s = setup()
    s.hub.registerConnector(
      connector("files", { requires: { capabilities: ["files.read"] }, tools: [tool("read")] }),
    )
    s.hub.registerTargetKind(
      targetKind({
        id: "workspace",
        targets: [{ kind: "workspace", id: "w1", title: "notes" }],
        capabilities: ["files.read"],
      }),
    )
    const bot = pageOf(s.deps, { kind: "target", target: s.bot1 })
    const workspace = pageOf(s.deps, { kind: "target", target: { kind: "workspace", id: "w1" } })
    const stateOf = (page: typeof bot, id: string) =>
      page.catalog.find((choice) => choice.id === id)?.state.kind
    expect([stateOf(bot, "files"), stateOf(workspace, "files")]).toEqual(["unmet", "available"])
  })

  it("refuses a target that is not listed", () => {
    const s = setup()
    expect(() => pageOf(s.deps, { kind: "target", target: { kind: "bot", id: "nope" } })).toThrow(
      /bot\/nope/,
    )
  })
})
