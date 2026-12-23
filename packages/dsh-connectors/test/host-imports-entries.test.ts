import { describe, expect, it } from "vitest"
import {
  type ConnectorEntry,
  type ConnectorJson,
  defineSource,
  type EntryImportResult,
  type ImportedEntry,
} from "../src/contract"
import {
  connector,
  type EntrySetup,
  emptyValues,
  entrySetup,
  target,
  targetKind,
} from "./support/hub"

const refusal = (result: EntryImportResult) => {
  if (result.ok) throw new Error("the import was expected to be refused")
  return result.refusal
}

const addCatalog = async (
  setup: EntrySetup,
  connectorId: string,
  scope: ImportedEntry["scope"] = { kind: "global" },
) => {
  const result = await setup.hub.entries.add({
    source: { id: "catalog", input: { connector: connectorId } },
    scope,
    base: emptyValues(),
  })
  if (!result.ok) throw new Error(JSON.stringify(result.refusal))
  return result.entry
}

const numberSource = () =>
  defineSource<ConnectorJson, number>({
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
    reviseState: (previous) => previous,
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

const imported = (over: Partial<ImportedEntry> = {}): ImportedEntry => ({
  source: { id: "catalog", input: { connector: "wiki" } },
  scope: { kind: "global" },
  base: emptyValues(),
  createdAt: 777,
  ...over,
})

describe("imports.entry", () => {
  it("stores the entry with its own id, state, overrides and creation time", async () => {
    const setup = entrySetup({ newId: () => "entry-id" })
    setup.hub.registerSource(numberSource())
    let calls = 0
    setup.hub.entries.subscribe(() => {
      calls++
    })
    const override = {
      enabled: false,
      accounts: ["work"],
      settings: { mode: true },
      permissions: { search: { permission: "ask" as const } },
    }
    const result = await setup.hub.imports.entry({
      source: { id: "revising", input: "wiki" },
      state: 5,
      scope: { kind: "global" },
      base: emptyValues({ settings: { mode: false }, accounts: ["work"] }),
      initially: { bot: true, workspace: false },
      createdAt: 777,
      overrides: [{ target: setup.bot1, override }],
    })
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    const expected: ConnectorEntry = {
      id: "entry-id",
      source: { id: "revising", input: "wiki" },
      scope: { kind: "global" },
      base: { accounts: ["work"], settings: { mode: false }, permissions: {} },
      initially: { bot: true, workspace: false },
      createdAt: 777,
    }
    expect(result.entry).toEqual(expected)
    expect(setup.hub.entries.get("entry-id")).toEqual(expected)
    expect(setup.fixture.states.get("entry-id")).toEqual({ entryId: "entry-id", state: 105 })
    expect(setup.hub.entries.override(setup.bot1, "entry-id")).toEqual(override)
    expect(calls).toBe(1)
  })

  it("stores the initial state of the source when no state is imported", async () => {
    const setup = entrySetup({ newId: () => "entry-id" })
    const result = await setup.hub.imports.entry(imported())
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(setup.fixture.states.get("entry-id")).toEqual({ entryId: "entry-id", state: null })
    expect(result.entry.createdAt).toBe(777)
  })

  it("stores a blocked enabled override without refusing it", async () => {
    const setup = entrySetup()
    setup.hub.registerConnector(connector("blocked", { requires: { capabilities: ["process"] } }))
    const result = await setup.hub.imports.entry(
      imported({
        source: { id: "catalog", input: { connector: "blocked" } },
        initially: { bot: false },
        overrides: [{ target: setup.bot1, override: { enabled: true } }],
      }),
    )
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === result.entry.id)
    expect(resolved?.switch).toEqual({ on: true, overridden: true })
    expect(resolved?.active).toBe(false)
    expect(resolved?.blocks).toEqual([{ kind: "capabilities", missing: ["process"] }])
  })

  it("refuses the same source, input, scope and duplicate problems as entries.add", async () => {
    const setup = entrySetup()
    expect(
      refusal(
        await setup.hub.imports.entry(
          imported({ source: { id: "unknown", input: { connector: "wiki" } } }),
        ),
      ),
    ).toEqual({ kind: "source-missing", source: "unknown" })
    expect(
      refusal(
        await setup.hub.imports.entry(imported({ source: { id: "catalog", input: "wiki" } })),
      ),
    ).toMatchObject({ kind: "invalid-input" })
    setup.hub.registerTargetKind(
      targetKind({ id: "locked", ownsScope: false, targets: [target("l1", "locked")] }),
    )
    for (const scopeTarget of [
      { kind: "missing", id: "x" },
      { kind: "locked", id: "l1" },
      { kind: "bot", id: "b9" },
    ]) {
      expect(
        refusal(
          await setup.hub.imports.entry(
            imported({ scope: { kind: "target", target: scopeTarget } }),
          ),
        ).kind,
      ).toBe("scope")
    }
    expect(
      refusal(
        await setup.hub.imports.entry(
          imported({ scope: { kind: "target", target: setup.bot1 }, initially: { bot: true } }),
        ),
      ).kind,
    ).toBe("scope")
    await addCatalog(setup, "wiki")
    expect(refusal(await setup.hub.imports.entry(imported()))).toEqual({
      kind: "duplicate",
      connector: "wiki",
      targets: [],
    })
    expect(setup.hub.entries.list()).toHaveLength(1)
  })

  it("refuses a target entry duplicate and lets another target in", async () => {
    const setup = entrySetup()
    await addCatalog(setup, "wiki", { kind: "target", target: setup.bot1 })
    expect(
      refusal(
        await setup.hub.imports.entry(imported({ scope: { kind: "target", target: setup.bot1 } })),
      ),
    ).toEqual({ kind: "duplicate", connector: "wiki", targets: [setup.bot1] })
    await expect(
      setup.hub.imports.entry(imported({ scope: { kind: "target", target: setup.bot2 } })),
    ).resolves.toMatchObject({ ok: true })
  })

  it("refuses state that the source does not accept and stores nothing", async () => {
    const setup = entrySetup()
    setup.hub.registerSource(numberSource())
    const result = await setup.hub.imports.entry(
      imported({ source: { id: "revising", input: "wiki" }, state: "bad" }),
    )
    expect(refusal(result)).toMatchObject({ kind: "invalid-state" })
    expect(setup.hub.entries.list()).toEqual([])
    expect(setup.fixture.states.size).toBe(0)
    expect(setup.fixture.overrides.size).toBe(0)
  })

  it("refuses base values and override values that the definition does not accept", async () => {
    const setup = entrySetup()
    expect(
      refusal(
        await setup.hub.imports.entry(
          imported({ base: emptyValues({ settings: { mode: "no" as never } }) }),
        ),
      ).kind,
    ).toBe("invalid-values")
    const result = await setup.hub.imports.entry(
      imported({
        overrides: [
          {
            target: setup.bot1,
            override: { permissions: { missingTool: { permission: "allow" } } },
          },
        ],
      }),
    )
    expect(refusal(result)).toMatchObject({
      kind: "invalid-override",
      target: setup.bot1,
    })
    expect(setup.hub.entries.list()).toEqual([])
    expect(setup.fixture.overrides.size).toBe(0)
  })

  it("refuses overrides of missing, unlisted, hidden or repeated targets", async () => {
    const setup = entrySetup({
      newId: (() => {
        let next = 0
        return () => `entry-${++next}`
      })(),
    })
    const missing = await setup.hub.imports.entry(
      imported({
        overrides: [{ target: { kind: "missing", id: "x" }, override: { enabled: true } }],
      }),
    )
    expect(refusal(missing)).toMatchObject({
      kind: "override-target",
      target: { kind: "missing", id: "x" },
    })
    const unlisted = await setup.hub.imports.entry(
      imported({
        overrides: [{ target: target("b9"), override: { enabled: true } }],
      }),
    )
    expect(refusal(unlisted)).toMatchObject({
      kind: "override-target",
      target: target("b9"),
    })
    const hidden = await setup.hub.imports.entry(
      imported({
        scope: { kind: "target", target: setup.bot1 },
        overrides: [{ target: setup.bot2, override: { enabled: true } }],
      }),
    )
    expect(refusal(hidden)).toMatchObject({
      kind: "override-target",
      target: setup.bot2,
    })
    const repeated = await setup.hub.imports.entry(
      imported({
        overrides: [
          { target: setup.bot1, override: { enabled: true } },
          { target: setup.bot1, override: { enabled: false } },
        ],
      }),
    )
    expect(refusal(repeated)).toMatchObject({
      kind: "override-target",
      target: setup.bot1,
    })
    expect(setup.hub.entries.list()).toEqual([])
    expect(setup.fixture.states.size).toBe(0)
    expect(setup.fixture.overrides.size).toBe(0)
  })

  it("refuses a creation time that is not a time", async () => {
    const setup = entrySetup()
    const result = await setup.hub.imports.entry(imported({ createdAt: -1 }))
    expect(refusal(result).kind).toBe("invalid-input")
    expect(setup.hub.entries.list()).toEqual([])
  })
})
