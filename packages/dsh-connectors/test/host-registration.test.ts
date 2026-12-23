import { describe, expect, it } from "vitest"
import {
  type AnyConnectorDefinition,
  CONNECTOR_ID,
  type ConnectorJson,
  defineSource,
  type TargetView,
} from "../src/contract"
import { CATALOG_SOURCE_ID, catalogSource } from "../src/host/catalog-source"
import { connector, hubFixture, target, targetKind, tool } from "./support/hub"

const stateSource = (id = "stateful") =>
  defineSource<ConnectorJson, number>({
    id,
    label: { en: id },
    description: { en: `The ${id} source.` },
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
      if (typeof input !== "string") {
        return { kind: "problem", problem: { en: "input must be a connector id" } }
      }
      const definition = catalog.connector(input)
      return definition === undefined
        ? { kind: "problem", problem: { en: `connector "${input}" is not installed` } }
        : { kind: "definition", definition }
    },
  })

const bot1 = target("b1")
const bot2 = target("b2")

describe("registerConnector", () => {
  it("registers a definition, lists it, and removes it with the disposer", () => {
    const h = hubFixture()
    const definition = connector("wiki")
    const dispose = h.hub.registerConnector(definition)
    expect(h.hub.catalog()).toEqual([
      {
        id: "wiki",
        name: definition.name,
        description: definition.description,
        icon: definition.icon,
        capabilities: [],
      },
    ])
    dispose()
    expect(h.hub.catalog()).toEqual([])
    dispose()
    expect(h.hub.registerConnector(definition)).toBeTypeOf("function")
  })

  it("refuses invalid definitions with clear messages", () => {
    const h = hubFixture()
    const cases: readonly [string, AnyConnectorDefinition, string][] = [
      ["bad id", connector("Bad-Id"), "id"],
      ["bad tool name", connector("wiki", { tools: [tool("Bad")] }), "tool name"],
      ["duplicate tool", connector("wiki", { tools: [tool("search"), tool("search")] }), "twice"],
      ["reserved tool", connector("wiki", { tools: [tool("accounts")] }), "reserved"],
      ["long tool name", connector("a".repeat(32), { tools: [tool("b".repeat(32))] }), "64"],
      [
        "bad settings",
        connector("wiki", {
          settings: [
            {
              key: "mode",
              kind: "toggle",
              label: { en: "Mode" },
              agent: { note: "Turns the mode on.", change: "free" },
              default: "yes",
            },
          ] as never,
        }),
        "settings",
      ],
      ["self requirement", connector("wiki", { requires: { connectors: ["wiki"] } }), "itself"],
    ]
    for (const [name, definition, message] of cases) {
      expect(() => h.hub.registerConnector(definition), name).toThrow(message)
    }
    expect(CONNECTOR_ID.test("wiki")).toBe(true)
  })

  it("refuses a duplicate connector id", () => {
    const h = hubFixture()
    h.hub.registerConnector(connector("wiki"))
    expect(() => h.hub.registerConnector(connector("wiki"))).toThrow("already registered")
  })

  it("notifies entries listeners when a connector changes", () => {
    const h = hubFixture()
    let calls = 0
    h.hub.entries.subscribe(() => {
      calls++
    })
    const dispose = h.hub.registerConnector(connector("wiki"))
    expect(calls).toBe(1)
    dispose()
    expect(calls).toBe(2)
  })
})

describe("registerSource", () => {
  it("refuses a bad id and a duplicate id", () => {
    const h = hubFixture()
    expect(() => h.hub.registerSource({ ...stateSource(), id: "Bad-Id" })).toThrow("source id")
    h.hub.registerSource(stateSource())
    expect(() => h.hub.registerSource(stateSource())).toThrow("already registered")
  })

  it("lets only its handle write state for its own entries", async () => {
    const h = hubFixture()
    h.hub.registerConnector(connector("wiki"))
    const source = stateSource()
    const handle = h.hub.registerSource(source)
    const other = h.hub.registerSource(stateSource("other"))
    const added = await h.hub.entries.add({
      source: { id: "stateful", input: "wiki" },
      scope: { kind: "global" },
      base: { accounts: [], settings: {}, permissions: {} },
    })
    if (!added.ok) throw new Error("the entry was not added")
    let calls = 0
    h.hub.entries.subscribe(() => {
      calls++
    })
    await handle.writeState(added.entry.id, 4)
    expect(h.states.get(added.entry.id)?.state).toBe(4)
    expect(calls).toBe(1)
    await expect(handle.writeState(added.entry.id, -1)).rejects.toThrow("refused the state")
    await expect(other.writeState(added.entry.id, 4)).rejects.toThrow("not from source")
    await expect(handle.writeState("missing", 4)).rejects.toThrow("no entry")
    handle.dispose()
    await expect(handle.writeState(added.entry.id, 4)).rejects.toThrow("not registered")
    await expect(h.hub.entries.get(added.entry.id)).toBeDefined()
  })

  it("refuses to write through a disposed handle", async () => {
    const h = hubFixture()
    h.hub.registerConnector(connector("wiki"))
    const handle = h.hub.registerSource(stateSource())
    handle.dispose()
    await expect(handle.writeState("e1", 1)).rejects.toThrow("not registered")
    expect(() => h.hub.registerSource(stateSource())).not.toThrow()
  })

  it("lists the catalog source first and the rest by id", () => {
    const h = hubFixture()
    h.hub.registerSource(stateSource("zebra"))
    h.hub.registerSource(catalogSource)
    h.hub.registerSource(stateSource("alpha"))
    expect(h.hub.sources().map((source) => source.id)).toEqual([
      CATALOG_SOURCE_ID,
      "alpha",
      "zebra",
    ])
  })
})

describe("the catalog source", () => {
  it("takes a connector id as input and reports it", () => {
    expect(catalogSource.parseInput({ connector: "wiki" })).toEqual({
      ok: true,
      value: { connector: "wiki" },
    })
    expect(catalogSource.parseInput({ connector: "Bad" }).ok).toBe(false)
    expect(catalogSource.parseInput("wiki").ok).toBe(false)
    expect(catalogSource.connectorOf({ connector: "wiki" })).toBe("wiki")
    expect(catalogSource.initialState({ connector: "wiki" })).toBeNull()
    expect(catalogSource.reviseState(null, { connector: "wiki" })).toBeNull()
    expect(catalogSource.parseState(null)).toEqual({ ok: true, value: null })
    expect(catalogSource.parseState(1).ok).toBe(false)
  })

  it("builds the registered definition or a problem saying it is not installed", () => {
    const definition = connector("wiki")
    const view = {
      connector: (id: string) => (id === "wiki" ? definition : undefined),
    }
    const input = { connector: "wiki" }
    expect(catalogSource.build(input, null, view)).toEqual({
      kind: "definition",
      definition,
    })
    const missing = catalogSource.build({ connector: "missing" }, null, view)
    expect(missing.kind).toBe("problem")
    if (missing.kind === "problem") expect(missing.problem.en).toContain("not installed")
  })
})

describe("registerTargetKind", () => {
  it("refuses a bad id and a duplicate id", () => {
    const h = hubFixture()
    expect(() => h.hub.registerTargetKind(targetKind({ id: "Bad-Id" }))).toThrow("target kind id")
    h.hub.registerTargetKind(targetKind({ id: "bot" }))
    expect(() => h.hub.registerTargetKind(targetKind({ id: "bot" }))).toThrow("already registered")
  })

  it("lists the targets of all kinds", () => {
    const h = hubFixture()
    h.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot1, bot2] }))
    h.hub.registerTargetKind(targetKind({ id: "workspace", targets: [target("w1", "workspace")] }))
    expect(h.hub.targets().map((view) => `${view.kind}/${view.id}`)).toEqual([
      "bot/b1",
      "bot/b2",
      "workspace/w1",
    ])
  })

  it("notifies listeners and reads the kind again when changed is called", async () => {
    const h = hubFixture()
    h.hub.registerConnector(connector("wiki", { requires: { capabilities: ["files.read"] } }))
    h.hub.registerSource(catalogSource)
    const capabilities: "files.read"[] = []
    const handle = h.hub.registerTargetKind(
      targetKind({ id: "bot", targets: [bot1], capabilities }),
    )
    const added = await h.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: { accounts: [], settings: {}, permissions: {} },
      initially: { bot: true },
    })
    if (!added.ok) throw new Error("the entry was not added")
    expect(h.hub.entries.resolve(bot1).entries[0]?.blocks).toEqual([
      { kind: "capabilities", missing: ["files.read"] },
    ])
    let calls = 0
    h.hub.entries.subscribe(() => {
      calls++
    })
    capabilities.push("files.read")
    handle.changed()
    expect(calls).toBe(1)
    expect(h.hub.entries.resolve(bot1).entries[0]?.blocks).toEqual([])
    expect(h.hub.entries.resolve(bot1).entries[0]?.active).toBe(true)
  })

  it("removes the entries and overrides of a removed target", async () => {
    const h = hubFixture()
    h.hub.registerConnector(connector("wiki"))
    h.hub.registerConnector(connector("other"))
    h.hub.registerSource(catalogSource)
    const handle = h.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot1, bot2] }))
    const global = await h.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: { accounts: [], settings: {}, permissions: {} },
      initially: { bot: true },
    })
    const local = await h.hub.entries.add({
      source: { id: "catalog", input: { connector: "other" } },
      scope: { kind: "target", target: bot1 },
      base: { accounts: [], settings: {}, permissions: {} },
    })
    const otherLocal = await h.hub.entries.add({
      source: { id: "catalog", input: { connector: "other" } },
      scope: { kind: "target", target: bot2 },
      base: { accounts: [], settings: {}, permissions: {} },
    })
    if (!global.ok || !local.ok || !otherLocal.ok) throw new Error("entries were not added")
    await h.hub.entries.setOverride(bot1, global.entry.id, { enabled: false })
    await h.hub.entries.setOverride(bot2, global.entry.id, { enabled: false })
    await handle.removed(bot1)
    expect(h.hub.entries.list().map((entry) => entry.id)).toEqual([
      global.entry.id,
      otherLocal.entry.id,
    ])
    expect(h.states.has(local.entry.id)).toBe(false)
    expect(h.hub.entries.override(bot1, global.entry.id)).toBeUndefined()
    expect(h.hub.entries.override(bot2, global.entry.id)).toEqual({ enabled: false })
  })

  it("unregisters a kind on dispose but keeps its stored data", async () => {
    const h = hubFixture()
    h.hub.registerConnector(connector("wiki"))
    h.hub.registerSource(catalogSource)
    const handle = h.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot1] }))
    const added = await h.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "target", target: bot1 },
      base: { accounts: [], settings: {}, permissions: {} },
    })
    if (!added.ok) throw new Error("the entry was not added")
    handle.dispose()
    expect(h.hub.targets()).toEqual([])
    expect(h.hub.entries.list().map((entry) => entry.id)).toEqual([added.entry.id])
    const next = h.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot1] }))
    expect(h.hub.targets()).toEqual([bot1])
    next.dispose()
  })
})

describe("catalog", () => {
  it("lists registered connectors", () => {
    const h = hubFixture()
    h.hub.registerConnector(connector("wiki"))
    h.hub.registerConnector(connector("mail"))
    expect(h.hub.catalog().map((item) => item.id)).toEqual(["wiki", "mail"])
  })

  it("merges the capabilities of the connector and all its tools", () => {
    const h = hubFixture()
    h.hub.registerConnector(
      connector("wiki", {
        requires: { capabilities: ["files.read"] },
        tools: [
          { ...tool("search"), requires: ["files.write"] },
          { ...tool("edit"), requires: ["files.read", "process"] },
        ],
      }),
    )
    expect(h.hub.catalog()[0]?.capabilities).toEqual(["files.read", "files.write", "process"])
  })
})

describe("targets", () => {
  it("lists every target view from every kind", () => {
    const h = hubFixture()
    const views: readonly TargetView[] = [bot1]
    h.hub.registerTargetKind(targetKind({ id: "bot", targets: views }))
    expect(h.hub.targets()).toEqual([bot1])
  })
})
