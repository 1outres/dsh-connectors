import { describe, expect, it } from "vitest"
import type {
  AdmissionRequest,
  AnyConnectorDefinition,
  ConnectorEntry,
  ConnectorScope,
  ConnectorText,
  TargetOverride,
  TargetView,
} from "../src/contract"
import { type ResolutionEntry, type ResolutionKind, resolveTarget } from "../src/shared/resolution"

const target: TargetView = { kind: "bot", id: "b1", title: "Bot 1" }

const def = (id: string, over: Record<string, unknown> = {}): AnyConnectorDefinition =>
  ({
    id,
    name: { en: id },
    description: { en: id },
    icon: { kind: "builtin", name: "book" },
    tools: [
      {
        name: "run",
        description: "Run.",
        permission: { default: "allow" },
        preview: () => ({ title: "Run", fields: [] }),
        execute: async () => ({ text: "" }),
      },
    ],
    ...over,
  }) as never

const entry = (
  id: string,
  scope: ConnectorScope = { kind: "global" },
  over: Partial<ConnectorEntry> = {},
): ConnectorEntry => ({
  id,
  source: { id: "catalog", input: { connector: id } },
  scope,
  base: { accounts: [], settings: {}, permissions: {} },
  initially: {},
  createdAt: 1,
  ...over,
})

const item = (
  id: string,
  over: {
    readonly connector?: string
    readonly definition?: AnyConnectorDefinition
    readonly entry?: ConnectorEntry
  } = {},
  entryOver: Partial<ConnectorEntry> = {},
): ResolutionEntry => ({
  state: "built",
  entry: over.entry ?? entry(id, { kind: "global" }, entryOver),
  connector: over.connector ?? id,
  definition: over.definition ?? def(id),
})

const missing = (id: string): ResolutionEntry => ({
  state: "source-missing",
  entry: entry(id),
})

const problem = (
  id: string,
  text: ConnectorText,
  connector: string | undefined = id,
): ResolutionEntry => ({
  state: "problem",
  entry: entry(id),
  ...(connector === undefined ? {} : { connector }),
  problem: text,
})

const kind = (over: Partial<ResolutionKind> = {}): ResolutionKind => ({
  id: "bot",
  capabilities: [],
  ...over,
})

const resolve = (
  entries: readonly ResolutionEntry[],
  options: {
    kind?: ResolutionKind
    overrides?: Readonly<Record<string, TargetOverride>>
  } = {},
) =>
  resolveTarget({
    target,
    kind: options.kind ?? kind(),
    entries,
    overrideOf: (entryId) => options.overrides?.[entryId],
  })

describe("resolveTarget switch and visibility", () => {
  it("resolves only visible entries and the switch", () => {
    const result = resolve([
      item("g", {}, { initially: { bot: true } }),
      item("off"),
      item("local", { entry: entry("local", { kind: "target", target }) }),
      item("other", {
        entry: entry("other", { kind: "target", target: { kind: "bot", id: "b2" } }),
      }),
    ])
    expect(result.target).toEqual(target)
    expect(result.entries.map((resolved) => resolved.entry.id)).toEqual(["g", "off", "local"])
    expect(result.entries.map((resolved) => resolved.active)).toEqual([true, false, true])
    expect(result.entries[1]?.switch).toEqual({ on: false, overridden: false })
  })

  it("reports overridden switches", () => {
    const result = resolve(
      [item("g", { entry: entry("g", { kind: "global" }) }, { initially: {} })],
      {
        overrides: { g: { enabled: true } },
      },
    )
    expect(result.entries[0]?.switch).toEqual({ on: true, overridden: true })
    expect(result.entries[0]?.active).toBe(true)
  })

  it("names each entry whose definition was built", () => {
    const result = resolve([
      item("g", { definition: def("g", { name: { en: "Wiki", ja: "ウィキ" } }) }),
      problem("p", { en: "not installed" }),
      missing("m"),
    ])
    expect(result.entries[0]?.name).toEqual({ en: "Wiki", ja: "ウィキ" })
    expect(result.entries[1]?.name).toBeUndefined()
    expect(result.entries[2]?.name).toBeUndefined()
  })

  it("describes the events of each entry whose definition has them", () => {
    const events = {
      kinds: [{ kind: "mail", label: { en: "New mail" } }],
      urgency: "batched",
      intervalMs: 60_000,
      poll: async () => ({ events: [], cursor: null }),
    }
    const result = resolve([item("g", { definition: def("g", { events }) }), item("q")])
    expect(result.entries[0]?.events).toEqual({
      urgency: "batched",
      kinds: [{ kind: "mail", label: { en: "New mail" } }],
    })
    expect(result.entries[1]?.events).toBeUndefined()
  })

  it("describes the setting fields and tools of each entry whose definition was built", () => {
    const field = {
      key: "folder",
      kind: "text",
      label: { en: "Folder" },
      agent: { note: "Where to look.", change: "free" },
      maxLength: 40,
      default: "inbox",
    }
    const tool = (name: string, over: Record<string, unknown> = {}) => ({
      name,
      description: `${name}.`,
      permission: { default: "ask", byTargetKind: { bot: "allow" } },
      preview: () => ({ title: name, fields: [] }),
      execute: async () => ({ text: "" }),
      ...over,
    })
    const definition = def("g", {
      settings: [field],
      tools: [
        tool("read", { readOnly: true }),
        tool("send"),
        tool("save", { requires: ["files.write"] }),
      ],
    })
    const result = resolve(
      [
        item(
          "g",
          { definition },
          { base: { accounts: [], settings: {}, permissions: { send: "ask" } } },
        ),
        missing("m"),
      ],
      { overrides: { g: { permissions: { save: { permission: "disallow" } } } } },
    )
    expect(result.entries[0]?.details).toEqual({
      settings: [field],
      tools: [
        { name: "read", description: "read.", readOnly: true, requires: [], permission: "allow" },
        { name: "send", description: "send.", readOnly: false, requires: [], permission: "ask" },
        {
          name: "save",
          description: "save.",
          readOnly: false,
          requires: ["files.write"],
          permission: "disallow",
        },
      ],
    })
    expect(result.entries[1]?.details).toBeUndefined()
  })
})

describe("resolveTarget blocks", () => {
  it("reports a missing source with no connector id", () => {
    const result = resolve([missing("g")])
    expect(result.entries[0]?.blocks).toEqual([{ kind: "source-missing", source: "catalog" }])
    expect(result.entries[0]?.active).toBe(false)
    expect(result.entries[0]?.entry.connector).toBeUndefined()
  })

  it("reports a build problem", () => {
    const result = resolve([problem("g", { en: "not installed" })])
    expect(result.entries[0]?.blocks).toEqual([
      { kind: "build-problem", problem: { en: "not installed" } },
    ])
  })

  it("keeps a build problem that only waits for the owner to finish the setup", () => {
    const result = resolve([
      { state: "problem", entry: entry("g"), problem: { en: "load the tools" }, unfinished: true },
    ])
    expect(result.entries[0]?.blocks).toEqual([
      { kind: "build-problem", problem: { en: "load the tools" }, unfinished: true },
    ])
  })

  it("reports a build problem with no connector id", () => {
    const result = resolve([{ state: "problem", entry: entry("g"), problem: { en: "bad input" } }])
    expect(result.entries[0]?.blocks).toEqual([
      { kind: "build-problem", problem: { en: "bad input" } },
    ])
    expect(result.entries[0]?.entry.connector).toBeUndefined()
  })

  it("reports disallowed target kinds", () => {
    const result = resolve([
      item("g", { definition: def("g", { requires: { targetKinds: ["workspace"] } }) }),
    ])
    expect(result.entries[0]?.blocks).toEqual([{ kind: "target-kind", allowed: ["workspace"] }])
  })

  it("reports missing capabilities but ignores tool-level requirements", () => {
    const result = resolve(
      [
        item("g", {
          definition: def("g", {
            requires: { capabilities: ["files.read", "process"] },
            tools: [
              {
                name: "run",
                description: "Run.",
                permission: { default: "allow" },
                requires: ["vault"],
                preview: () => ({ title: "Run", fields: [] }),
                execute: async () => ({ text: "" }),
              },
            ],
          }),
        }),
      ],
      { kind: kind({ capabilities: ["files.read"] }) },
    )
    expect(result.entries[0]?.blocks).toEqual([{ kind: "capabilities", missing: ["process"] }])
  })

  it("reports a session class the target kind does not have", () => {
    const blocked = resolve([item("g", { definition: def("g", { sessions: { bot: "main" } }) })], {
      kind: kind({ sessionClasses: [{ id: "working", label: { en: "Working" } }] }),
    })
    expect(blocked.entries[0]?.blocks).toEqual([{ kind: "session-class", sessionClass: "main" }])
    const allowed = resolve([item("g", { definition: def("g", { sessions: { bot: "main" } }) })], {
      kind: kind({ sessionClasses: [{ id: "main", label: { en: "Main" } }] }),
    })
    expect(allowed.entries[0]?.blocks).toEqual([])
  })

  it("reports a refused admission and passes its request", () => {
    const requests: AdmissionRequest[] = []
    const result = resolve(
      [item("g", { definition: def("g", { requires: { capabilities: ["process"] } }) })],
      {
        kind: kind({
          capabilities: ["process"],
          admit: (request) => {
            requests.push(request)
            return { admitted: false, reason: { en: "too small" } }
          },
        }),
      },
    )
    expect(result.entries[0]?.blocks).toEqual([{ kind: "admission", reason: { en: "too small" } }])
    expect(requests[0]).toEqual({
      target: { kind: "bot", id: "b1" },
      entry: result.entries[0]?.entry,
      connector: "g",
      capabilities: ["process"],
    })
  })

  it("computes blocks even when the switch is off", () => {
    const result = resolve([
      item("g", { definition: def("g", { requires: { targetKinds: ["workspace"] } }) }),
    ])
    expect(result.entries[0]?.switch.on).toBe(false)
    expect(result.entries[0]?.blocks).toHaveLength(1)
  })

  it("reports a conflict on both visible entries", () => {
    const result = resolve([item("a", { connector: "same" }), item("b", { connector: "same" })])
    expect(result.entries[0]?.blocks).toEqual([{ kind: "conflict", entries: ["a", "b"] }])
    expect(result.entries[1]?.blocks).toEqual([{ kind: "conflict", entries: ["a", "b"] }])
    expect(result.entries[0]?.active).toBe(false)
    expect(result.entries[1]?.active).toBe(false)
  })
})

describe("resolveTarget requirements", () => {
  it("reports missing and off requirements", () => {
    const missing = resolve([
      item("a", { definition: def("a", { requires: { connectors: ["b"] } }) }),
    ])
    expect(missing.entries[0]?.blocks).toEqual([
      { kind: "requirements-missing", connectors: ["b"] },
    ])
    expect(missing.entries[0]?.active).toBe(false)

    const off = resolve([
      item("a", { definition: def("a", { requires: { connectors: ["b"] } }) }),
      item("b", {}, { initially: {} }),
    ])
    expect(off.entries[0]?.blocks).toEqual([{ kind: "requirements-off", connectors: ["b"] }])
    expect(off.entries[0]?.active).toBe(false)
  })

  it("activates an entry when its requirements are active", () => {
    const result = resolve([
      item(
        "a",
        { definition: def("a", { requires: { connectors: ["b"] } }) },
        { initially: { bot: true } },
      ),
      item("b", {}, { initially: { bot: true } }),
    ])
    expect(result.entries[0]?.blocks).toEqual([])
    expect(result.entries[0]?.active).toBe(true)
    expect(result.entries[1]?.active).toBe(true)
  })

  it("drops requirements until nothing changes", () => {
    const result = resolve([
      item("a", {}, { initially: {} }),
      item("b", { definition: def("b", { requires: { connectors: ["a"] } }) }),
      item("c", { definition: def("c", { requires: { connectors: ["b"] } }) }),
    ])
    expect(result.entries.map((resolved) => resolved.active)).toEqual([false, false, false])
    expect(result.entries[1]?.blocks).toEqual([{ kind: "requirements-off", connectors: ["a"] }])
    expect(result.entries[2]?.blocks).toEqual([{ kind: "requirements-off", connectors: ["b"] }])
  })

  it("keeps a satisfied requirement chain active", () => {
    const result = resolve([
      item("a", {}, { initially: { bot: true } }),
      item(
        "b",
        { definition: def("b", { requires: { connectors: ["a"] } }) },
        { initially: { bot: true } },
      ),
      item(
        "c",
        { definition: def("c", { requires: { connectors: ["b"] } }) },
        { initially: { bot: true } },
      ),
    ])
    expect(result.entries.map((resolved) => resolved.active)).toEqual([true, true, true])
  })

  it("lists both missing and off requirements", () => {
    const result = resolve([
      item("a", { definition: def("a", { requires: { connectors: ["b", "c"] } }) }),
      item("b", {}, { initially: {} }),
    ])
    expect(result.entries[0]?.blocks).toEqual([
      { kind: "requirements-missing", connectors: ["c"] },
      { kind: "requirements-off", connectors: ["b"] },
    ])
  })
})

describe("resolveTarget ordering", () => {
  it("puts blocks in the documented order", () => {
    const result = resolve(
      [
        item("g", {
          definition: def("g", {
            requires: { targetKinds: ["workspace"], capabilities: ["process"], connectors: ["b"] },
            sessions: { bot: "main" },
          }),
        }),
      ],
      {
        kind: kind({
          capabilities: [],
          admit: () => ({ admitted: false, reason: { en: "no" } }),
        }),
      },
    )
    expect(result.entries[0]?.blocks.map((block) => block.kind)).toEqual([
      "target-kind",
      "capabilities",
      "requirements-missing",
      "session-class",
      "admission",
    ])
  })
})
