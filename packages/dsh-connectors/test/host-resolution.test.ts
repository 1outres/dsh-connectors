import { describe, expect, it } from "vitest"
import {
  type ConnectorJson,
  defineSource,
  type EntryBlock,
  type EscalationRequest,
} from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import {
  addCatalogEntry,
  connector,
  emptyValues,
  entrySetup,
  hubFixture,
  target,
  targetKind,
  wikiDefinition,
} from "./support/hub"

const countingSource = (count: () => void) =>
  defineSource<ConnectorJson, number>({
    id: "counting",
    label: { en: "Counting" },
    description: { en: "Counts builds." },
    icon: { kind: "builtin", name: "book" },
    parseInput(raw) {
      return typeof raw === "string"
        ? { ok: true, value: raw }
        : { ok: false, problem: { en: "input must be a connector id" } }
    },
    parseState(raw) {
      return typeof raw === "number" && raw >= 0
        ? { ok: true, value: raw }
        : { ok: false, problem: { en: "state must be a non-negative number" } }
    },
    initialState: () => 0,
    reviseState: (previous) => previous,
    connectorOf(input) {
      if (typeof input !== "string") throw new Error("input must be a connector id")
      return input
    },
    build(input, _state, catalog) {
      count()
      if (typeof input !== "string") {
        return { kind: "problem", problem: { en: "input must be a connector id" } }
      }
      const definition = catalog.connector(input)
      return definition === undefined
        ? { kind: "problem", problem: { en: `connector "${input}" is not installed` } }
        : { kind: "definition", definition }
    },
  })

describe("definition cache", () => {
  it("builds once for repeated resolution and again when input, state or the registry changes", async () => {
    let builds = 0
    const setup = entrySetup()
    const handle = setup.hub.registerSource(countingSource(() => builds++))
    const added = await setup.hub.entries.add({
      source: { id: "counting", input: "wiki" },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    const entryId = added.entry.id
    builds = 0
    setup.hub.entries.resolve(setup.bot1)
    setup.hub.entries.resolve(setup.bot1)
    expect(builds).toBe(1)

    await handle.writeState(entryId, 1)
    builds = 0
    setup.hub.entries.resolve(setup.bot1)
    setup.hub.entries.resolve(setup.bot1)
    expect(builds).toBe(1)

    builds = 0
    const base = await setup.hub.entries.setBase(entryId, emptyValues({ accounts: ["work"] }))
    expect(base.ok).toBe(true)
    setup.hub.entries.resolve(setup.bot1)
    expect(builds).toBe(0)

    builds = 0
    const input = await setup.hub.entries.setInput(entryId, "other")
    expect(input.ok).toBe(true)
    const afterInput = builds
    setup.hub.entries.resolve(setup.bot1)
    expect(builds).toBe(afterInput + 1)

    builds = 0
    setup.hub.registerConnector(connector("extra"))
    setup.hub.entries.resolve(setup.bot1)
    expect(builds).toBe(1)
  })
})

describe("entries.resolve", () => {
  it("uses the target kind view, the entry views and the kind escalate", async () => {
    const h = hubFixture()
    h.hub.registerSource(catalogSource)
    h.hub.registerConnector(wikiDefinition())
    const bot = target("b1")
    const requests: EscalationRequest[] = []
    h.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [bot],
        escalate: (request) => {
          requests.push(request)
          return request.tool === "search" ? "disallow" : request.permission
        },
      }),
    )
    const added = await h.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    const result = h.hub.entries.resolve(bot)
    expect(result.target).toEqual(bot)
    const resolved = result.entries[0]
    expect(resolved?.entry).toEqual({
      id: added.entry.id,
      source: "catalog",
      connector: "wiki",
      scope: { kind: "global" },
    })
    expect(resolved?.values.permissions).toEqual({ search: "disallow", edit: "disallow" })
    const search = requests.find((request) => request.tool === "search")
    expect(search).toEqual({
      target: bot,
      entry: resolved?.entry,
      tool: "search",
      permission: "ask",
    })
  })

  it("refuses an unknown target kind and a target that the kind does not list", () => {
    const setup = entrySetup()
    expect(() => setup.hub.entries.resolve({ kind: "missing", id: "x" })).toThrow("not registered")
    expect(() => setup.hub.entries.resolve({ kind: "bot", id: "b9" })).toThrow("not listed")
  })

  it("reports a catalog connector that is not installed as a build problem", async () => {
    const setup = entrySetup()
    const added = await setup.hub.entries.add({
      source: { id: "catalog", input: { connector: "missing" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === added.entry.id)
    expect(resolved?.active).toBe(false)
    expect(resolved?.entry.connector).toBe("missing")
    const kinds = (resolved?.blocks ?? []).map((block: EntryBlock) => block.kind)
    expect(kinds).toEqual(["build-problem"])
    const problem = resolved?.blocks[0]
    if (problem?.kind === "build-problem") expect(problem.problem.en).toContain("not installed")
  })

  it("reports a missing source without a connector id", async () => {
    const setup = entrySetup()
    const wiki = await addCatalogEntry(
      setup,
      "wiki",
      { kind: "global" },
      {
        initially: { bot: true },
      },
    )
    setup.catalog.dispose()
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === wiki.id)
    expect(resolved?.active).toBe(false)
    expect(resolved?.entry.connector).toBeUndefined()
    expect(resolved?.blocks).toEqual([{ kind: "source-missing", source: "catalog" }])
  })

  it("reports stored input that the source no longer parses as a build problem", async () => {
    const setup = entrySetup()
    const handle = setup.hub.registerSource(countingSource(() => {}))
    const added = await setup.hub.entries.add({
      source: { id: "counting", input: "wiki" },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    handle.dispose()
    setup.hub.registerSource(
      defineSource<ConnectorJson, number>({
        id: "counting",
        label: { en: "Counting" },
        description: { en: "Rejects the old input." },
        icon: { kind: "builtin", name: "book" },
        parseInput: () => ({ ok: false, problem: { en: "the input format changed" } }),
        parseState: (raw) => ({ ok: true, value: typeof raw === "number" ? raw : 0 }),
        initialState: () => 0,
        reviseState: (previous) => previous,
        connectorOf: () => "wiki",
        build: () => ({ kind: "problem", problem: { en: "unused" } }),
      }),
    )
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === added.entry.id)
    expect(resolved?.active).toBe(false)
    expect(resolved?.entry.connector).toBeUndefined()
    expect(resolved?.blocks).toEqual([
      { kind: "build-problem", problem: { en: "the input format changed" } },
    ])
  })

  it("builds effective values from base and override", async () => {
    const setup = entrySetup()
    const wiki = await addCatalogEntry(
      setup,
      "wiki",
      { kind: "global" },
      {
        base: emptyValues({ accounts: ["base"], settings: { mode: true } }),
        initially: { bot: true },
      },
    )
    const stored = await setup.hub.entries.setOverride(setup.bot1, wiki.id, {
      accounts: ["work"],
      settings: { mode: false },
      permissions: { search: { permission: "allow" } },
    })
    expect(stored.ok).toBe(true)
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === wiki.id)
    expect(resolved?.values.accounts).toEqual(["work"])
    expect(resolved?.values.settings).toEqual({ mode: false })
    expect(resolved?.values.permissions).toEqual({ search: "allow", edit: "disallow" })
  })

  it("uses the defined permission default and escalation from the target kind", async () => {
    const setup = entrySetup()
    const wiki = await addCatalogEntry(
      setup,
      "wiki",
      { kind: "global" },
      {
        initially: { bot: true },
      },
    )
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === wiki.id)
    expect(resolved?.values.permissions).toEqual({ search: "ask", edit: "disallow" })
  })
})
