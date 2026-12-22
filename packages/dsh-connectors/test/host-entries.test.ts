import { describe, expect, it } from "vitest"
import {
  type ConnectorJson,
  type ConnectorScope,
  defineSource,
  type EntryChange,
  type NewEntry,
  type TargetRef,
} from "../src/contract"
import {
  connector,
  type EntrySetup,
  emptyValues,
  entrySetup,
  target,
  targetKind,
} from "./support/hub"

const addCatalog = async (
  setup: EntrySetup,
  connectorId: string,
  scope: ConnectorScope = { kind: "global" },
  over: Partial<Pick<NewEntry, "base" | "initially">> = {},
) => {
  const result = await setup.hub.entries.add({
    source: { id: "catalog", input: { connector: connectorId } },
    scope,
    base: emptyValues(),
    ...over,
  })
  if (!result.ok) throw new Error(JSON.stringify(result.refusal))
  return result.entry
}

const refusal = (result: EntryChange) => {
  if (result.ok) throw new Error("the change was expected to be refused")
  return result.refusal
}

describe("entries.add", () => {
  it("stores an entry with an injected id and clock and its initial state", async () => {
    const setup = entrySetup({ newId: () => "entry-id", now: () => 777 })
    let calls = 0
    setup.hub.entries.subscribe(() => {
      calls++
    })
    const result = await setup.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues({
        accounts: ["work"],
        settings: { mode: false },
        permissions: { search: "ask" },
      }),
      initially: { bot: true },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.entry).toEqual({
      id: "entry-id",
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: {
        accounts: ["work"],
        settings: { mode: false },
        permissions: { search: "ask" },
      },
      initially: { bot: true },
      createdAt: 777,
    })
    expect(setup.hub.entries.get("entry-id")).toEqual(result.entry)
    expect(setup.hub.entries.list()).toEqual([result.entry])
    expect(setup.fixture.states.get("entry-id")).toEqual({ entryId: "entry-id", state: null })
    expect(calls).toBe(1)
  })

  it("refuses a missing source", async () => {
    const setup = entrySetup()
    const result = await setup.hub.entries.add({
      source: { id: "unknown", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    expect(refusal(result)).toEqual({ kind: "source-missing", source: "unknown" })
    expect(setup.hub.entries.list()).toEqual([])
  })

  it("refuses input that the source does not parse", async () => {
    const setup = entrySetup()
    const result = await setup.hub.entries.add({
      source: { id: "catalog", input: "wiki" },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    const refused = refusal(result)
    expect(refused.kind).toBe("invalid-input")
    if (refused.kind === "invalid-input") expect(refused.problem.en.length).toBeGreaterThan(0)
  })

  it("refuses base values that the definition does not accept", async () => {
    const setup = entrySetup()
    const cases = [
      emptyValues({ accounts: "a" as never }),
      emptyValues({ settings: { other: true } }),
      emptyValues({ permissions: { other: "allow" } }),
      emptyValues({ permissions: { search: "sometimes" as never } }),
    ]
    for (const base of cases) {
      const result = await setup.hub.entries.add({
        source: { id: "catalog", input: { connector: "wiki" } },
        scope: { kind: "global" },
        base,
      })
      expect(refusal(result).kind).toBe("invalid-values")
    }
    expect(setup.hub.entries.list()).toEqual([])
  })

  it("refuses a scope whose kind is missing, cannot own scopes, or does not list the target", async () => {
    const setup = entrySetup()
    setup.hub.registerTargetKind(
      targetKind({ id: "locked", ownsScope: false, targets: [target("l1", "locked")] }),
    )
    const cases: readonly [TargetRef, string][] = [
      [{ kind: "missing", id: "x" }, "not registered"],
      [{ kind: "locked", id: "l1" }, "cannot hold"],
      [{ kind: "bot", id: "b9" }, "not listed"],
    ]
    for (const [scopeTarget, message] of cases) {
      const result = await setup.hub.entries.add({
        source: { id: "catalog", input: { connector: "wiki" } },
        scope: { kind: "target", target: scopeTarget },
        base: emptyValues(),
      })
      const refused = refusal(result)
      expect(refused.kind).toBe("scope")
      if (refused.kind === "scope") expect(refused.reason.en).toContain(message)
    }
  })

  it("refuses initially on a target scope", async () => {
    const setup = entrySetup()
    const result = await setup.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "target", target: setup.bot1 },
      base: emptyValues(),
      initially: { bot: true },
    })
    const refused = refusal(result)
    expect(refused.kind).toBe("scope")
    if (refused.kind === "scope") expect(refused.reason.en).toContain("initially")
  })

  it("refuses a global entry and a target entry of the same connector", async () => {
    const setup = entrySetup()
    await addCatalog(setup, "wiki")
    expect(
      refusal(
        await setup.hub.entries.add({
          source: { id: "catalog", input: { connector: "wiki" } },
          scope: { kind: "global" },
          base: emptyValues(),
        }),
      ),
    ).toEqual({ kind: "duplicate", connector: "wiki", targets: [] })
    expect(
      refusal(
        await setup.hub.entries.add({
          source: { id: "catalog", input: { connector: "wiki" } },
          scope: { kind: "target", target: setup.bot1 },
          base: emptyValues(),
        }),
      ),
    ).toEqual({ kind: "duplicate", connector: "wiki", targets: [setup.bot1] })
  })

  it("refuses a target entry that clashes in the same target but lets another target and connector in", async () => {
    const setup = entrySetup()
    await addCatalog(setup, "wiki", { kind: "target", target: setup.bot1 })
    expect(
      refusal(
        await setup.hub.entries.add({
          source: { id: "catalog", input: { connector: "wiki" } },
          scope: { kind: "target", target: setup.bot1 },
          base: emptyValues(),
        }),
      ),
    ).toEqual({ kind: "duplicate", connector: "wiki", targets: [setup.bot1] })
    expect(
      refusal(
        await setup.hub.entries.add({
          source: { id: "catalog", input: { connector: "wiki" } },
          scope: { kind: "global" },
          base: emptyValues(),
        }),
      ),
    ).toEqual({ kind: "duplicate", connector: "wiki", targets: [setup.bot1] })
    await expect(
      addCatalog(setup, "wiki", { kind: "target", target: setup.bot2 }),
    ).resolves.toBeDefined()
    await expect(addCatalog(setup, "other")).resolves.toBeDefined()
  })
})

describe("entries.setInput", () => {
  it("parses the input again, ignores the entry itself and checks duplicates", async () => {
    const setup = entrySetup()
    const wiki = await addCatalog(setup, "wiki")
    const same = await setup.hub.entries.setInput(wiki.id, { connector: "wiki" })
    expect(same.ok).toBe(true)
    const other = await addCatalog(setup, "other")
    expect(other.id.length).toBeGreaterThan(0)
    expect(refusal(await setup.hub.entries.setInput(wiki.id, { connector: "other" }))).toEqual({
      kind: "duplicate",
      connector: "other",
      targets: [],
    })
    expect(setup.hub.entries.get(wiki.id)?.source.input).toEqual({ connector: "wiki" })
    expect(refusal(await setup.hub.entries.setInput(wiki.id, "wiki"))).toMatchObject({
      kind: "invalid-input",
    })
    expect(refusal(await setup.hub.entries.setInput("missing", { connector: "wiki" }))).toEqual({
      kind: "not-found",
      entry: "missing",
    })
  })

  it("refuses an entry whose source is no longer registered", async () => {
    const setup = entrySetup()
    const wiki = await addCatalog(setup, "wiki")
    setup.catalog.dispose()
    expect(refusal(await setup.hub.entries.setInput(wiki.id, { connector: "other" }))).toEqual({
      kind: "source-missing",
      source: "catalog",
    })
  })

  it("stores the new input and checks the base against the new definition", async () => {
    const setup = entrySetup()
    const wiki = await addCatalog(setup, "wiki")
    const result = await setup.hub.entries.setInput(wiki.id, { connector: "other" })
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.entry.source.input).toEqual({ connector: "other" })
    expect(setup.hub.entries.get(wiki.id)?.source.input).toEqual({ connector: "other" })
  })

  it("refuses a new input whose definition cannot check the stored base", async () => {
    const setup = entrySetup()
    const wiki = await addCatalog(
      setup,
      "wiki",
      { kind: "global" },
      {
        base: emptyValues({ settings: { mode: false } }),
      },
    )
    expect(refusal(await setup.hub.entries.setInput(wiki.id, { connector: "other" })).kind).toBe(
      "invalid-values",
    )
    expect(setup.hub.entries.get(wiki.id)?.source.input).toEqual({ connector: "wiki" })
  })

  it("stores the revised state from the parsed previous state", async () => {
    const setup = entrySetup()
    const source = defineSource<ConnectorJson, number>({
      id: "revising",
      label: { en: "Revising" },
      description: { en: "Revises its state." },
      icon: { kind: "builtin", name: "book" },
      parseInput(raw) {
        return typeof raw === "string"
          ? { ok: true, value: raw }
          : { ok: false, problem: { en: "input must be a connector id" } }
      },
      parseState(raw) {
        return typeof raw === "number"
          ? { ok: true, value: raw + 100 }
          : { ok: false, problem: { en: "state must be a number" } }
      },
      initialState: () => 1,
      reviseState: (previous, input) => (input === "other" ? previous + 10 : previous),
      connectorOf(input) {
        if (typeof input !== "string") throw new Error("input must be a connector id")
        return input
      },
      build(input, _state, catalog) {
        if (typeof input !== "string") {
          return { kind: "problem", problem: { en: "input must be a connector id" } }
        }
        const definition = catalog.connector(input)
        return definition === undefined
          ? { kind: "problem", problem: { en: `connector "${input}" is not installed` } }
          : { kind: "definition", definition }
      },
    })
    setup.hub.registerSource(source)
    const added = await setup.hub.entries.add({
      source: { id: "revising", input: "wiki" },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    expect(setup.fixture.states.get(added.entry.id)?.state).toBe(1)
    const result = await setup.hub.entries.setInput(added.entry.id, "other")
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.entry.source.input).toBe("other")
    expect(setup.fixture.states.get(added.entry.id)?.state).toBe(111)
  })
})

describe("entries.setBase", () => {
  it("replaces and checks the base values", async () => {
    const setup = entrySetup()
    const wiki = await addCatalog(setup, "wiki")
    const result = await setup.hub.entries.setBase(wiki.id, {
      accounts: ["work"],
      settings: { mode: false },
      permissions: { search: "ask" },
    })
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.entry.base).toEqual({
      accounts: ["work"],
      settings: { mode: false },
      permissions: { search: "ask" },
    })
    expect(setup.hub.entries.get(wiki.id)?.base).toEqual(result.entry.base)
    expect(
      refusal(await setup.hub.entries.setBase(wiki.id, emptyValues({ settings: { other: true } })))
        .kind,
    ).toBe("invalid-values")
    expect(
      refusal(
        await setup.hub.entries.setBase(wiki.id, emptyValues({ permissions: { other: "allow" } })),
      ).kind,
    ).toBe("invalid-values")
    expect(setup.hub.entries.get(wiki.id)?.base).toEqual(result.entry.base)
    expect(refusal(await setup.hub.entries.setBase("missing", emptyValues()))).toEqual({
      kind: "not-found",
      entry: "missing",
    })
  })
})

describe("entries.setInitially", () => {
  it("replaces initially for a global entry and checks its shape", async () => {
    const setup = entrySetup()
    const wiki = await addCatalog(setup, "wiki")
    const result = await setup.hub.entries.setInitially(wiki.id, { bot: true, workspace: false })
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.entry.initially).toEqual({ bot: true, workspace: false })
    expect(
      refusal(await setup.hub.entries.setInitially(wiki.id, { bot: "yes" as never })).kind,
    ).toBe("invalid-input")
    expect(refusal(await setup.hub.entries.setInitially(wiki.id, { "Bad-Id": true })).kind).toBe(
      "invalid-input",
    )
    expect(refusal(await setup.hub.entries.setInitially("missing", { bot: true }))).toEqual({
      kind: "not-found",
      entry: "missing",
    })
  })

  it("refuses a target entry", async () => {
    const setup = entrySetup()
    const other = await addCatalog(setup, "other", { kind: "target", target: setup.bot1 })
    expect(refusal(await setup.hub.entries.setInitially(other.id, { bot: true })).kind).toBe(
      "scope",
    )
  })

  it("is not refused by blocks, which leave the target inactive with the reason", async () => {
    const setup = entrySetup()
    setup.hub.registerConnector(connector("blocked", { requires: { capabilities: ["process"] } }))
    const entry = await addCatalog(setup, "blocked")
    const result = await setup.hub.entries.setInitially(entry.id, { bot: true })
    expect(result.ok).toBe(true)
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === entry.id)
    expect(resolved?.active).toBe(false)
    expect(resolved?.switch.on).toBe(true)
    expect(resolved?.blocks).toEqual([{ kind: "capabilities", missing: ["process"] }])
  })
})

describe("entries.remove", () => {
  it("deletes the entry, its state and all its overrides", async () => {
    const setup = entrySetup()
    const wiki = await addCatalog(setup, "wiki")
    const override = await setup.hub.entries.setOverride(setup.bot1, wiki.id, { enabled: false })
    expect(override.ok).toBe(true)
    await setup.hub.entries.remove(wiki.id)
    expect(setup.hub.entries.get(wiki.id)).toBeUndefined()
    expect(setup.hub.entries.list()).toEqual([])
    expect(setup.fixture.states.has(wiki.id)).toBe(false)
    expect([...setup.fixture.overrides.values()].some((record) => record.entryId === wiki.id)).toBe(
      false,
    )
    expect(setup.hub.entries.resolve(setup.bot1).entries).toEqual([])
  })
})

describe("the write queue", () => {
  it("checks each write against the state left by the write before it", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let reached: () => void = () => {}
    const reachedPromise = new Promise<void>((resolve) => {
      reached = resolve
    })
    let first = true
    const setup = entrySetup({
      wrapRepository: (repository) => ({
        ...repository,
        async putEntry(entry) {
          if (first) {
            first = false
            reached()
            await gate
          }
          await repository.putEntry(entry)
        },
      }),
    })
    const firstChange = setup.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    await reachedPromise
    const secondChange = setup.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    release()
    const [firstResult, secondResult] = await Promise.all([firstChange, secondChange])
    expect(firstResult.ok).toBe(true)
    expect(refusal(secondResult)).toEqual({
      kind: "duplicate",
      connector: "wiki",
      targets: [],
    })
    expect(setup.hub.entries.list()).toHaveLength(1)
  })
})
