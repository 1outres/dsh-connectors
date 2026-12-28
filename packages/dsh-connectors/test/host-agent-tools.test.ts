import { describe, expect, it } from "vitest"
import { type AnyConnectorDefinition, defineConnector } from "../src/contract"
import { HostAgentTools } from "../src/host/agent-tools"
import { catalogSource } from "../src/host/catalog-source"
import type { HostToolMount } from "../src/host/host-tools"
import { addCatalogEntry, hubFixture, target, targetKind, tool } from "./support/hub"

const roomOne = target("r1", "room")
const roomTwo = target("r2", "room")

const definition = (): AnyConnectorDefinition =>
  defineConnector({
    id: "wiki",
    name: { en: "Wiki" },
    description: { en: "A wiki." },
    icon: { kind: "builtin", name: "book" },
    tools: [tool("search"), tool("two"), tool("three")],
  })

const setup = async () => {
  const fixture = hubFixture()
  fixture.hub.registerSource(catalogSource)
  const wiki = definition()
  fixture.hub.registerConnector(wiki)
  const mapping = new Map<string, string>([
    ["s1", "r1"],
    ["s2", "r2"],
  ])
  let lookups = 0
  const kind = fixture.hub.registerTargetKind(
    targetKind({
      id: "room",
      targets: [roomOne, roomTwo],
      surface: {
        kind: "host",
        targetOfSession(sessionId) {
          lookups += 1
          const room = mapping.get(sessionId)
          if (room === undefined) return { kind: "none" }
          return { kind: "target", target: { kind: "room", id: room } }
        },
      },
    }),
  )
  const added = await addCatalogEntry(
    {
      hub: fixture.hub,
      fixture,
      kind,
      bot1: roomOne,
      bot2: roomTwo,
      wiki,
      catalog: undefined as never,
    },
    "wiki",
    { kind: "global" },
    { initially: { room: true } },
  )
  return {
    fixture,
    hub: fixture.hub,
    added,
    lookups: () => lookups,
    resetLookups: () => {
      lookups = 0
    },
  }
}

const mountOf = (hostTools: HostAgentTools): HostToolMount => ({
  register: (def, offered) => hostTools.register(def, offered),
  batch: (work) => hostTools.batch(work),
  refreshAll: () => hostTools.refreshAll(),
})

describe("HostAgentTools groups", () => {
  it("evaluates a group once per agent and refresh for many tools", async () => {
    const s = await setup()
    const hostTools = new HostAgentTools()
    const unmount = s.fixture.runtime.mountHostSurface("room", mountOf(hostTools))
    const agentOne = { id: "s1" } as never
    const agentTwo = { id: "s2" } as never
    hostTools.refresh(agentOne)
    hostTools.refresh(agentTwo)
    expect(
      hostTools.entries
        .getAll(agentOne)
        .map((item) => item.name)
        .sort(),
    ).toEqual(["wiki_search", "wiki_three", "wiki_two"])
    s.resetLookups()
    hostTools.refresh(agentOne)
    expect(s.lookups()).toBe(1)
    hostTools.refresh(agentTwo)
    expect(s.lookups()).toBe(2)
    unmount()
  })

  it("refreshes an agent once for a sync that adds many tools", async () => {
    const s = await setup()
    const hostTools = new HostAgentTools()
    const agentOne = { id: "s1" } as never
    hostTools.refresh(agentOne)
    let notifications = 0
    hostTools.subscribe(() => {
      notifications += 1
    })
    s.resetLookups()
    const unmount = s.fixture.runtime.mountHostSurface("room", mountOf(hostTools))
    expect(hostTools.entries.get("wiki_search", agentOne)?.name).toBe("wiki_search")
    expect(s.lookups()).toBe(1)
    expect(notifications).toBe(1)
    unmount()
  })
})
