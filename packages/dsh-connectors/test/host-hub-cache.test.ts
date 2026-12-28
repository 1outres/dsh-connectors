import { describe, expect, it } from "vitest"
import type { CapabilityKey, ConnectorHub, NewEntry, TargetKind, TargetRef } from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import { fakeClock } from "./support/clock"
import { connectionInfo, fakeConnections } from "./support/connections"
import {
  connector,
  emptyValues,
  hubFixture,
  target,
  targetKind,
  wikiDefinition,
} from "./support/hub"

const entryIn = (hub: ConnectorHub, targetRef: TargetRef, entryId: string) =>
  hub.entries.resolve(targetRef).entries.find((item) => item.entry.id === entryId)

const cachedSetup = () => {
  const fixture = hubFixture()
  fixture.hub.registerSource(catalogSource)
  fixture.hub.registerConnector(wikiDefinition())
  fixture.hub.registerConnector(connector("other"))
  const bot = target("b1")
  const base = targetKind({ id: "bot", targets: [bot] })
  const capabilityCalls = new Map<string, number>()
  const kind: TargetKind = {
    ...base,
    capabilities(ref) {
      capabilityCalls.set(ref.id, (capabilityCalls.get(ref.id) ?? 0) + 1)
      return base.capabilities(ref)
    },
  }
  const handle = fixture.hub.registerTargetKind(kind)
  const add = async (
    connectorId: string,
    over: Partial<Pick<NewEntry, "base" | "initially">> = {},
  ) => {
    const result = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: connectorId } },
      scope: { kind: "global" },
      base: over.base ?? emptyValues(),
      initially: over.initially ?? { bot: true },
    })
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    return result.entry
  }
  return { fixture, hub: fixture.hub, bot, kind: handle, add, capabilityCalls }
}

describe("server-side hub caching", () => {
  it("reads only the target that is asked for", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(wikiDefinition())
    const bots = Array.from({ length: 80 }, (_, index) => target(`b${index}`))
    const capabilityCalls = new Map<string, number>()
    const admitCalls = new Map<string, number>()
    const base = targetKind({ id: "bot", targets: bots })
    const kind: TargetKind = {
      ...base,
      capabilities(ref) {
        capabilityCalls.set(ref.id, (capabilityCalls.get(ref.id) ?? 0) + 1)
        return base.capabilities(ref)
      },
      admit(request) {
        admitCalls.set(request.target.id, (admitCalls.get(request.target.id) ?? 0) + 1)
        return { admitted: true }
      },
    }
    fixture.hub.registerTargetKind(kind)
    const added = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    const first = bots[0]
    if (first === undefined) throw new Error("no target")
    capabilityCalls.clear()
    admitCalls.clear()
    expect(fixture.hub.readiness.readiness(first, added.entry.id)).toEqual({
      state: "ready",
      since: 1_000,
    })
    expect(capabilityCalls.get(first.id)).toBe(1)
    expect(admitCalls.get(first.id)).toBe(1)
    for (const view of bots.slice(1)) {
      expect(capabilityCalls.get(view.id) ?? 0).toBe(0)
      expect(admitCalls.get(view.id) ?? 0).toBe(0)
    }
  })

  it("resolves each target at most once in a scheduled sync", async () => {
    const clock = fakeClock()
    let entryLists = 0
    const fixture = hubFixture({
      later: (ms, work) => clock.later(ms, work),
      wrapRepository: (repository) => ({
        ...repository,
        entries() {
          entryLists += 1
          return repository.entries()
        },
      }),
    })
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(wikiDefinition())
    const bots = Array.from({ length: 78 }, (_, index) => target(`b${index}`))
    const capabilityCalls = new Map<string, number>()
    const base = targetKind({ id: "bot", targets: bots })
    const kind: TargetKind = {
      ...base,
      capabilities(ref) {
        capabilityCalls.set(ref.id, (capabilityCalls.get(ref.id) ?? 0) + 1)
        return base.capabilities(ref)
      },
    }
    fixture.hub.registerTargetKind(kind)
    const added = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    await clock.advance(0)
    entryLists = 0
    capabilityCalls.clear()
    const changed = await fixture.hub.entries.setBase(
      added.entry.id,
      emptyValues({ settings: { mode: false } }),
    )
    expect(changed.ok).toBe(true)
    entryLists = 0
    capabilityCalls.clear()
    await clock.advance(0)
    expect(entryLists).toBeLessThanOrEqual(bots.length)
    expect(entryLists).toBeGreaterThan(0)
    for (const view of bots) {
      expect(capabilityCalls.get(view.id) ?? 0).toBeLessThanOrEqual(1)
    }
  })

  it("does not recompute resolve and offers without a change", async () => {
    const s = cachedSetup()
    const entry = await s.add("wiki")
    const surface = s.kind.surface(s.bot)
    s.capabilityCalls.clear()
    const resolved = s.hub.entries.resolve(s.bot)
    expect(s.hub.entries.resolve(s.bot)).toBe(resolved)
    expect(s.capabilityCalls.get(s.bot.id)).toBe(1)
    const tools = surface.tools()
    expect(surface.tools()).toBe(tools)
    expect(tools.map((tool) => tool.name)).toContain("wiki_search")
    expect(entryIn(s.hub, s.bot, entry.id)?.switch.on).toBe(true)
    expect(s.capabilityCalls.get(s.bot.id)).toBe(2)
  })

  it("resolves fresh before and after setOverride even with a warm cache", async () => {
    const s = cachedSetup()
    const entry = await s.add("wiki")
    s.hub.entries.resolve(s.bot)
    s.capabilityCalls.clear()
    const changed = await s.hub.entries.setOverride(s.bot, entry.id, { enabled: false })
    expect(changed.ok).toBe(true)
    expect(s.capabilityCalls.get(s.bot.id)).toBe(2)
    expect(entryIn(s.hub, s.bot, entry.id)?.switch.on).toBe(false)
  })

  it("shows the new state to a listener that reads during the notification", async () => {
    const s = cachedSetup()
    const entry = await s.add("wiki")
    const seen: boolean[] = []
    const off = s.hub.entries.subscribe(() => {
      const resolved = entryIn(s.hub, s.bot, entry.id)
      if (resolved !== undefined) seen.push(resolved.switch.on)
    })
    const changed = await s.hub.entries.setOverride(s.bot, entry.id, { enabled: false })
    expect(changed.ok).toBe(true)
    expect(seen).toEqual([false])
    off()
  })

  it("reads the new override before the scheduled sync runs", async () => {
    const clock = fakeClock()
    const fixture = hubFixture({ later: (ms, work) => clock.later(ms, work) })
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(wikiDefinition())
    const bot = target("b1")
    fixture.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot] }))
    const added = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: {},
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    expect(fixture.hub.readiness.readiness(bot, added.entry.id)).toEqual({ state: "disabled" })
    const changed = await fixture.hub.entries.setOverride(bot, added.entry.id, { enabled: true })
    expect(changed.ok).toBe(true)
    expect(fixture.hub.readiness.readiness(bot, added.entry.id)).toEqual({
      state: "ready",
      since: 1_000,
    })
  })

  it("notices a changed generation without a notification", async () => {
    let generation: string | undefined
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(wikiDefinition())
    const bot = target("b1")
    fixture.hub.registerTargetKind(
      targetKind({ id: "bot", targets: [bot], generation: () => generation }),
    )
    const added = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    expect(fixture.hub.readiness.readiness(bot, added.entry.id)).toEqual({
      state: "unavailable",
      cause: "environment",
      reason: "the environment of bot b1 is not ready",
    })
    generation = "gen-1"
    expect(fixture.hub.readiness.readiness(bot, added.entry.id)).toEqual({
      state: "ready",
      since: 1_000,
    })
  })

  it("does not cache a resolution error", async () => {
    const s = cachedSetup()
    expect(() => s.hub.entries.resolve({ kind: "missing", id: "x" })).toThrow("not registered")
    expect(() => s.hub.entries.resolve({ kind: "missing", id: "x" })).toThrow("not registered")
    expect(() => s.hub.entries.resolve({ kind: "bot", id: "b9" })).toThrow("not listed")
    expect(() => s.hub.entries.resolve({ kind: "bot", id: "b9" })).toThrow("not listed")
    const late = target("x", "late")
    expect(() => s.hub.entries.resolve(late)).toThrow("not registered")
    s.hub.registerTargetKind(targetKind({ id: "late", targets: [late] }))
    expect(s.hub.entries.resolve(late).entries).toEqual([])
  })

  it("shows a fresh resolution after a base change", async () => {
    const s = cachedSetup()
    const entry = await s.add("wiki")
    expect(entryIn(s.hub, s.bot, entry.id)?.values.settings.mode).toBe(true)
    const changed = await s.hub.entries.setBase(
      entry.id,
      emptyValues({ settings: { mode: false } }),
    )
    expect(changed.ok).toBe(true)
    expect(entryIn(s.hub, s.bot, entry.id)?.values.settings.mode).toBe(false)
  })

  it("shows a fresh resolution after an entry is added and removed", async () => {
    const s = cachedSetup()
    const first = await s.add("wiki")
    const second = await s.add("other")
    expect(s.hub.entries.resolve(s.bot).entries.map((item) => item.entry.id)).toContain(second.id)
    await s.hub.entries.remove(first.id)
    const ids = s.hub.entries.resolve(s.bot).entries.map((item) => item.entry.id)
    expect(ids).not.toContain(first.id)
    expect(ids).toContain(second.id)
  })

  it("shows a fresh resolution after a connector is registered and removed", async () => {
    const s = cachedSetup()
    const entry = await s.add("extra")
    expect(entryIn(s.hub, s.bot, entry.id)?.active).toBe(false)
    const dispose = s.hub.registerConnector(connector("extra"))
    expect(entryIn(s.hub, s.bot, entry.id)?.active).toBe(true)
    dispose()
    expect(entryIn(s.hub, s.bot, entry.id)?.active).toBe(false)
  })

  it("shows fresh readiness after a consent change", async () => {
    const s = cachedSetup()
    const entry = await s.add("wiki")
    expect(s.hub.readiness.readiness(s.bot, entry.id)).toEqual({ state: "ready", since: 1_000 })
    s.fixture.runtime.consents.request({
      entryId: entry.id,
      digest: "d1",
      argv: ["echo", "hi"],
      cwd: "/work",
      envKeys: [],
    })
    expect(s.hub.readiness.readiness(s.bot, entry.id)).toEqual({
      state: "unavailable",
      cause: "consent",
      reason: 'the user must allow running "echo hi" for this connector',
    })
    await s.hub.consents.grant(entry.id, "d1")
    expect(s.hub.readiness.readiness(s.bot, entry.id)).toEqual({ state: "ready", since: 1_000 })
  })

  it("shows fresh offers after a gateway change", async () => {
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test")],
      usable: ["c1"],
    })
    const fixture = hubFixture({ connections: connections.gateway })
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(
      connector("wiki", { accounts: { kind: "oauth", provider: "acme", scopes: ["wiki"] } }),
    )
    const bot = target("b1")
    const kind = fixture.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot] }))
    const added = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues({ accounts: ["c1"] }),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    const changed = await fixture.hub.entries.setOverride(bot, added.entry.id, {
      permissions: { search: { accounts: { c1: "disallow" } } },
    })
    expect(changed.ok).toBe(true)
    const surface = kind.surface(bot)
    expect(surface.tools().map((tool) => tool.name)).not.toContain("wiki_search")
    connections.close("c1")
    expect(surface.tools().map((tool) => tool.name)).toContain("wiki_search")
  })

  it("shows a fresh resolution after a kind change", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(
      connector("needs", { requires: { capabilities: ["files.read"] } }),
    )
    const bot = target("b1")
    const capabilities: CapabilityKey[] = []
    const kind = fixture.hub.registerTargetKind(
      targetKind({ id: "bot", targets: [bot], capabilities }),
    )
    const added = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: "needs" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    expect(entryIn(fixture.hub, bot, added.entry.id)?.blocks).toEqual([
      { kind: "capabilities", missing: ["files.read"] },
    ])
    expect(entryIn(fixture.hub, bot, added.entry.id)?.active).toBe(false)
    capabilities.push("files.read")
    kind.changed()
    expect(entryIn(fixture.hub, bot, added.entry.id)?.blocks).toEqual([])
    expect(entryIn(fixture.hub, bot, added.entry.id)?.active).toBe(true)
  })
})
