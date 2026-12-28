import { describe, expect, it } from "vitest"
import type { TargetKind } from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import { fakeClock } from "./support/clock"
import {
  connector,
  emptyValues,
  hubFixture,
  target,
  targetKind,
  wikiDefinition,
} from "./support/hub"

const countingSetup = (count = 80) => {
  const clock = fakeClock()
  const fixture = hubFixture({ later: (ms, work) => clock.later(ms, work) })
  fixture.hub.registerSource(catalogSource)
  fixture.hub.registerConnector(wikiDefinition())
  fixture.hub.registerConnector(connector("other"))
  const bots = Array.from({ length: count }, (_, index) => target(`b${index}`))
  let listCalls = 0
  const base = targetKind({ id: "bot", targets: bots })
  const kind: TargetKind = {
    ...base,
    list() {
      listCalls += 1
      return base.list()
    },
  }
  fixture.hub.registerTargetKind(kind)
  const add = async (connectorId = "wiki") => {
    const result = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: connectorId } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    return result.entry
  }
  return {
    fixture,
    hub: fixture.hub,
    clock,
    bots,
    kind,
    add,
    listCalls: () => listCalls,
    resetListCalls: () => {
      listCalls = 0
    },
  }
}

describe("target view cache", () => {
  it("reads each kind's list a constant number of times in a scheduled sync", async () => {
    const s = countingSetup()
    const entry = await s.add()
    await s.clock.advance(0)
    s.resetListCalls()
    const changed = await s.hub.entries.setBase(
      entry.id,
      emptyValues({ settings: { mode: false } }),
    )
    expect(changed.ok).toBe(true)
    await s.clock.advance(0)
    expect(s.listCalls()).toBeGreaterThan(0)
    expect(s.listCalls()).toBeLessThanOrEqual(2)
  })

  it("reads a kind's list at most once per page read and none when views are kept", async () => {
    const s = countingSetup(2)
    await s.add("wiki")
    await s.add("other")
    const first = s.bots[0]
    if (first === undefined) throw new Error("no target")
    await s.clock.advance(0)
    s.resetListCalls()
    s.hub.readiness.readiness(first, "entry-1")
    s.hub.readiness.readiness(first, "entry-2")
    expect(s.listCalls()).toBe(0)
    const changed = await s.hub.entries.setOverride(first, "entry-1", { enabled: false })
    expect(changed.ok).toBe(true)
    s.resetListCalls()
    s.hub.readiness.readiness(first, "entry-1")
    s.hub.readiness.readiness(first, "entry-2")
    expect(s.listCalls()).toBeLessThanOrEqual(1)
    s.resetListCalls()
    s.hub.readiness.readiness(first, "entry-1")
    expect(s.listCalls()).toBe(0)
  })

  it("finds a target created before its kind notifies", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(wikiDefinition())
    const first = target("b1")
    const targets = [first]
    fixture.hub.registerTargetKind(targetKind({ id: "bot", targets }))
    const added = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    expect(fixture.hub.entries.resolve(first).target).toEqual(first)
    const created = target("b2")
    targets.push(created)
    expect(fixture.hub.entries.resolve(created).target).toEqual(created)
    expect(fixture.hub.readiness.readiness(created, added.entry.id)).toEqual({
      state: "ready",
      since: 1_000,
    })
    expect(fixture.hub.targets().some((view) => view.id === "b2")).toBe(true)
  })

  it("sees a removed or renamed target after a notification", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(wikiDefinition())
    const one = target("b1")
    const two = target("b2")
    const targets = [one, two]
    const base = targetKind({ id: "bot", targets })
    const handle = fixture.hub.registerTargetKind(base)
    const added = await fixture.hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { bot: true },
    })
    if (!added.ok) throw new Error(JSON.stringify(added.refusal))
    expect(fixture.hub.entries.resolve(one).target.title).toBe("bot b1")
    const renamed = { kind: "bot", id: "b1", title: "Renamed" }
    targets.splice(0, targets.length, renamed)
    handle.changed()
    expect(fixture.hub.entries.resolve(renamed).target.title).toBe("Renamed")
    expect(() => fixture.hub.entries.resolve(two)).toThrow("not listed")
  })
})
