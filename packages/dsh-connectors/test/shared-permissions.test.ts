import { describe, expect, it } from "vitest"
import type {
  AnyConnectorDefinition,
  ConnectorEntryView,
  EntryValues,
  Permission,
  TargetOverride,
} from "../src/contract"
import { visibleEntries } from "../src/shared/entries"
import { effectivePermission, strongerPermission } from "../src/shared/permissions"
import { checkEntryValues, checkOverride, effectiveValues } from "../src/shared/values"

const tool = (
  name: string,
  permission: {
    readonly default: Permission
    readonly byTargetKind?: Readonly<Record<string, Permission>>
  },
) => ({
  name,
  description: name,
  permission,
  preview: () => ({ title: name, fields: [] }),
  execute: async () => ({ text: "" }),
})

const definition = (over: Record<string, unknown> = {}): AnyConnectorDefinition =>
  ({
    id: "wiki",
    name: { en: "Wiki" },
    description: { en: "A wiki." },
    icon: { kind: "builtin", name: "book" },
    tools: [
      tool("search", { default: "allow", byTargetKind: { bot: "ask" } }),
      tool("edit", { default: "disallow" }),
    ],
    ...over,
  }) as never

const values = (over: Partial<EntryValues> = {}): EntryValues => ({
  accounts: ["a"],
  settings: {},
  permissions: {},
  ...over,
})

const view: ConnectorEntryView = {
  id: "e1",
  source: "catalog",
  connector: "wiki",
  scope: { kind: "global" },
}

describe("effectivePermission", () => {
  const search = tool("search", { default: "allow", byTargetKind: { bot: "ask" } })

  it("uses the per-account override first", () => {
    expect(
      effectivePermission({
        tool: search,
        targetKind: "bot",
        account: "work",
        base: values({ permissions: { search: "disallow" } }),
        override: {
          permissions: {
            search: { permission: "disallow", accounts: { work: "allow" } },
          },
        },
      }),
    ).toBe("allow")
  })

  it("falls back through the tool override, base, by target kind and default", () => {
    const override: TargetOverride = { permissions: { search: { permission: "disallow" } } }
    expect(
      effectivePermission({
        tool: search,
        targetKind: "bot",
        account: "unknown",
        base: values({ permissions: { search: "allow" } }),
        override,
      }),
    ).toBe("disallow")
    expect(
      effectivePermission({
        tool: search,
        targetKind: "bot",
        base: values({ permissions: { search: "allow" } }),
      }),
    ).toBe("allow")
    expect(
      effectivePermission({
        tool: search,
        targetKind: "bot",
        base: values(),
      }),
    ).toBe("ask")
    expect(
      effectivePermission({
        tool: search,
        targetKind: "workspace",
        base: values(),
      }),
    ).toBe("allow")
  })

  it("lets escalate make the permission stronger but never weaker", () => {
    expect(strongerPermission("allow", "ask")).toBe("ask")
    expect(strongerPermission("ask", "allow")).toBe("ask")
    expect(strongerPermission("ask", "disallow")).toBe("disallow")
    expect(
      effectivePermission({
        tool: search,
        targetKind: "bot",
        base: values({ permissions: { search: "allow" } }),
        escalate: () => "disallow",
      }),
    ).toBe("disallow")
    expect(
      effectivePermission({
        tool: search,
        targetKind: "bot",
        base: values({ permissions: { search: "disallow" } }),
        escalate: () => "allow",
      }),
    ).toBe("disallow")
  })
})

describe("effectiveValues", () => {
  const target = { kind: "bot", id: "b1", title: "Bot 1" }

  it("takes override accounts if set, else base", () => {
    expect(
      effectiveValues({
        definition: definition(),
        base: values({ accounts: ["base"] }),
        override: undefined,
        targetKind: "bot",
        entry: view,
        target,
      }).accounts,
    ).toEqual(["base"])
    expect(
      effectiveValues({
        definition: definition(),
        base: values({ accounts: ["base"] }),
        override: { accounts: ["work"] },
        targetKind: "bot",
        entry: view,
        target,
      }).accounts,
    ).toEqual(["work"])
  })

  it("merges setting defaults, base and override in that order", () => {
    const def = definition({
      settings: [
        {
          key: "mode",
          kind: "choice",
          label: { en: "Mode" },
          agent: { note: "mode", change: "free" },
          options: [
            { value: "a", label: { en: "A" } },
            { value: "b", label: { en: "B" } },
            { value: "c", label: { en: "C" } },
          ],
          default: "a",
        },
        {
          key: "limit",
          kind: "integer",
          label: { en: "Limit" },
          agent: { note: "limit", change: "free" },
          min: 1,
          max: 5,
          default: 1,
        },
      ],
    })
    expect(
      effectiveValues({
        definition: def,
        base: values({ settings: { mode: "b" } }),
        override: { settings: { limit: 4 } },
        targetKind: "bot",
        entry: view,
        target,
      }).settings,
    ).toEqual({ mode: "b", limit: 4 })
  })

  it("resolves tool permissions with defaults and overrides", () => {
    const result = effectiveValues({
      definition: definition(),
      base: values({ permissions: { edit: "allow" } }),
      override: { permissions: { search: { permission: "disallow" } } },
      targetKind: "bot",
      entry: view,
      target,
    })
    expect(result.permissions).toEqual({ search: "disallow", edit: "allow" })
  })

  it("applies escalate to resolved permissions", () => {
    const result = effectiveValues({
      definition: definition(),
      base: values(),
      override: undefined,
      targetKind: "bot",
      entry: view,
      target,
      escalate: (request) => (request.tool === "search" ? "disallow" : "allow"),
    })
    expect(result.permissions).toEqual({ search: "disallow", edit: "disallow" })
  })
})

describe("checkEntryValues", () => {
  it("accepts empty values without a definition", () => {
    expect(checkEntryValues(undefined, values({ accounts: [], permissions: {} })).ok).toBe(true)
  })

  it("refuses bad accounts, settings and permissions", () => {
    expect(checkEntryValues(definition(), values({ accounts: "a" as never })).ok).toBe(false)
    expect(checkEntryValues(definition(), values({ settings: { other: 1 } })).ok).toBe(false)
    expect(checkEntryValues(definition(), values({ permissions: { other: "allow" } })).ok).toBe(
      false,
    )
    expect(
      checkEntryValues(definition(), values({ permissions: { search: "sometimes" as never } })).ok,
    ).toBe(false)
  })

  it("refuses settings and permissions that cannot be checked without a definition", () => {
    expect(checkEntryValues(undefined, values({ settings: { mode: "a" } })).ok).toBe(false)
    expect(checkEntryValues(undefined, values({ permissions: { search: "allow" } })).ok).toBe(false)
  })
})

describe("checkOverride", () => {
  it("accepts an empty override without a definition", () => {
    expect(checkOverride(undefined, {})).toEqual({ ok: true, value: {} })
  })

  it("refuses unknown settings, unknown tools and bad permissions", () => {
    expect(checkOverride(definition(), { settings: { other: 1 } }).ok).toBe(false)
    expect(
      checkOverride(definition(), { permissions: { other: { permission: "allow" } } }).ok,
    ).toBe(false)
    expect(
      checkOverride(definition(), { permissions: { search: { permission: "no" as never } } }).ok,
    ).toBe(false)
    expect(
      checkOverride(definition(), {
        permissions: { search: { accounts: { work: "no" as never } } },
      }).ok,
    ).toBe(false)
  })

  it("keeps only the given override fields", () => {
    const checked = checkOverride(definition(), {
      enabled: true,
      permissions: { search: { accounts: { work: "ask" } } },
    })
    expect(checked).toEqual({
      ok: true,
      value: {
        enabled: true,
        permissions: { search: { accounts: { work: "ask" } } },
      },
    })
  })
})

describe("visibleEntries", () => {
  it("returns global entries and entries of the target", () => {
    const entries = [
      { id: "g", scope: { kind: "global" as const } },
      { id: "t", scope: { kind: "target" as const, target: { kind: "bot", id: "b1" } } },
      { id: "u", scope: { kind: "target" as const, target: { kind: "bot", id: "b2" } } },
    ]
    expect(visibleEntries(entries, { kind: "bot", id: "b1" }).map((entry) => entry.id)).toEqual([
      "g",
      "t",
    ])
  })
})
