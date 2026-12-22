import { describe, expect, it } from "vitest"
import type { OverrideChange } from "../src/contract"
import { addCatalogEntry, connector, entrySetup } from "./support/hub"

const refusal = (result: OverrideChange) => {
  if (result.ok) throw new Error("the change was expected to be refused")
  return result.refusal
}

describe("entries.setOverride", () => {
  it("refuses a missing entry and an entry that the target cannot see", async () => {
    const setup = entrySetup()
    expect(await setup.hub.entries.setOverride(setup.bot1, "missing", { enabled: false })).toEqual({
      ok: false,
      refusal: { kind: "not-found", entry: "missing" },
    })
    const other = await addCatalogEntry(setup, "other", {
      kind: "target",
      target: setup.bot2,
    })
    expect(await setup.hub.entries.setOverride(setup.bot1, other.id, { enabled: false })).toEqual({
      ok: false,
      refusal: { kind: "not-visible", entry: other.id },
    })
    expect(
      await setup.hub.entries.setOverride({ kind: "bot", id: "b9" }, other.id, {
        enabled: false,
      }),
    ).toEqual({ ok: false, refusal: { kind: "not-visible", entry: other.id } })
  })

  it("refuses to turn on an entry with blocks and does not store the override", async () => {
    const setup = entrySetup()
    setup.hub.registerConnector(connector("needs", { requires: { capabilities: ["process"] } }))
    const needs = await addCatalogEntry(setup, "needs")
    const result = await setup.hub.entries.setOverride(setup.bot1, needs.id, {
      enabled: true,
    })
    expect(refusal(result)).toEqual({
      kind: "blocked",
      blocks: [{ kind: "capabilities", missing: ["process"] }],
    })
    expect(setup.hub.entries.override(setup.bot1, needs.id)).toBeUndefined()
  })

  it("refuses to turn off an entry that another active entry requires", async () => {
    const setup = entrySetup()
    setup.hub.registerConnector(connector("client", { requires: { connectors: ["wiki"] } }))
    const wiki = await addCatalogEntry(
      setup,
      "wiki",
      { kind: "global" },
      {
        initially: { bot: true },
      },
    )
    const client = await addCatalogEntry(
      setup,
      "client",
      { kind: "global" },
      {
        initially: { bot: true },
      },
    )
    expect(client.id.length).toBeGreaterThan(0)
    const result = await setup.hub.entries.setOverride(setup.bot1, wiki.id, { enabled: false })
    expect(refusal(result)).toEqual({ kind: "required", connectors: ["client"] })
    expect(setup.hub.entries.override(setup.bot1, wiki.id)).toBeUndefined()
  })

  it("lets an entry turn off when the entries that require it are not active", async () => {
    const setup = entrySetup()
    setup.hub.registerConnector(connector("client", { requires: { connectors: ["wiki"] } }))
    const wiki = await addCatalogEntry(
      setup,
      "wiki",
      { kind: "global" },
      {
        initially: { bot: true },
      },
    )
    await addCatalogEntry(setup, "client")
    const result = await setup.hub.entries.setOverride(setup.bot1, wiki.id, { enabled: false })
    expect(result).toEqual({ ok: true, override: { enabled: false } })
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === wiki.id)
    expect(resolved?.switch).toEqual({ on: false, overridden: true })
  })

  it("returns invalid-values for settings and tool permissions the definition refuses", async () => {
    const setup = entrySetup()
    const wiki = await addCatalogEntry(
      setup,
      "wiki",
      { kind: "global" },
      {
        initially: { bot: true },
      },
    )
    const cases: readonly (readonly [unknown, string])[] = [
      [{ settings: { other: true } }, "not defined"],
      [{ permissions: { other: { permission: "allow" } } }, "no tool"],
      [{ permissions: { search: { permission: "no" } } }, "permission"],
      [{ enabled: "yes" }, "enabled"],
    ]
    for (const [override, message] of cases) {
      const result = await setup.hub.entries.setOverride(setup.bot1, wiki.id, override as never)
      expect(result.ok).toBe(false)
      if (result.ok) continue
      expect(result.refusal.kind).toBe("invalid-values")
      if (result.refusal.kind === "invalid-values") {
        expect(result.refusal.problem.en).toContain(message)
      }
    }
    expect(setup.hub.entries.override(setup.bot1, wiki.id)).toBeUndefined()
  })

  it("stores and returns a valid override and lets undefined remove it", async () => {
    const setup = entrySetup()
    const wiki = await addCatalogEntry(
      setup,
      "wiki",
      { kind: "global" },
      {
        initially: { bot: true },
      },
    )
    let calls = 0
    setup.hub.entries.subscribe(() => {
      calls++
    })
    const override = {
      enabled: false,
      accounts: ["work"],
      settings: { mode: false },
      permissions: { search: { permission: "ask" as const, accounts: { work: "allow" as const } } },
    }
    const stored = await setup.hub.entries.setOverride(setup.bot1, wiki.id, override)
    expect(stored).toEqual({ ok: true, override })
    expect(setup.hub.entries.override(setup.bot1, wiki.id)).toEqual(override)
    expect(calls).toBe(1)
    const removed = await setup.hub.entries.setOverride(setup.bot1, wiki.id, undefined)
    expect(removed).toEqual({ ok: true, override: undefined })
    expect(setup.hub.entries.override(setup.bot1, wiki.id)).toBeUndefined()
    expect(calls).toBe(2)
    const resolved = setup.hub.entries
      .resolve(setup.bot1)
      .entries.find((item) => item.entry.id === wiki.id)
    expect(resolved?.switch).toEqual({ on: true, overridden: false })
  })

  it("checks removing an override the same way as setting it", async () => {
    const setup = entrySetup()
    setup.hub.registerConnector(connector("needs", { requires: { capabilities: ["process"] } }))
    const needs = await addCatalogEntry(
      setup,
      "needs",
      { kind: "global" },
      {
        initially: { bot: true },
      },
    )
    const off = await setup.hub.entries.setOverride(setup.bot1, needs.id, { enabled: false })
    expect(off).toEqual({ ok: true, override: { enabled: false } })
    const result = await setup.hub.entries.setOverride(setup.bot1, needs.id, undefined)
    expect(refusal(result)).toEqual({
      kind: "blocked",
      blocks: [{ kind: "capabilities", missing: ["process"] }],
    })
    expect(setup.hub.entries.override(setup.bot1, needs.id)).toEqual({ enabled: false })
  })

  it("overrides a target-scoped entry", async () => {
    const setup = entrySetup()
    const other = await addCatalogEntry(setup, "other", {
      kind: "target",
      target: setup.bot1,
    })
    const result = await setup.hub.entries.setOverride(setup.bot1, other.id, {
      enabled: false,
      accounts: ["work"],
    })
    expect(result).toEqual({
      ok: true,
      override: { enabled: false, accounts: ["work"] },
    })
    expect(
      setup.hub.entries.resolve(setup.bot1).entries.find((item) => item.entry.id === other.id)
        ?.switch,
    ).toEqual({ on: false, overridden: true })
  })

  it("keeps a target entry on by default when no override exists", async () => {
    const setup = entrySetup()
    const other = await addCatalogEntry(setup, "other", {
      kind: "target",
      target: setup.bot1,
    })
    expect(setup.hub.entries.override(setup.bot1, other.id)).toBeUndefined()
    expect(
      setup.hub.entries.resolve(setup.bot1).entries.find((item) => item.entry.id === other.id)
        ?.switch,
    ).toEqual({ on: true, overridden: false })
  })
})
