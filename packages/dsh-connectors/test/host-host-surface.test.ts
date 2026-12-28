import type { ToolDefinition } from "@deepseek-ai/dsh-tools"
import { describe, expect, it } from "vitest"
import {
  type AnyConnectorDefinition,
  connectorTools,
  defineConnector,
  type TargetKind,
  type TargetView,
} from "../src/contract"
import {
  HostAgentTools,
  type HostToolAgent,
  type HostToolAvailability,
} from "../src/host/agent-tools"
import { catalogSource } from "../src/host/catalog-source"
import type { HostToolMount } from "../src/host/host-tools"
import { addCatalogEntry, emptyValues, hubFixture, target, targetKind } from "./support/hub"

interface Mounted {
  readonly definition: ToolDefinition
  readonly offered: HostToolAvailability
  readonly available: (agent: HostToolAgent) => boolean
  disposed: boolean
}

function fakeMount() {
  const mounted = new Map<string, Mounted>()
  let refreshes = 0
  const mount: HostToolMount = {
    register(definition, offered) {
      const entry: Mounted = {
        definition,
        offered,
        available: (agent) => offered(agent).has(definition.name),
        disposed: false,
      }
      mounted.set(definition.name, entry)
      return () => {
        entry.disposed = true
        if (mounted.get(definition.name) === entry) mounted.delete(definition.name)
      }
    },
    batch(work) {
      work()
    },
    refreshAll() {
      refreshes += 1
    },
  }
  return { mount, mounted, refreshes: () => refreshes }
}

const roomOne = target("r1", "room")
const roomTwo = target("r2", "room")

function setup(
  options: {
    readonly scope?: "global" | "room"
    readonly targets?: boolean
    readonly subscribe?: (listener: () => void) => () => void
  } = {},
) {
  let rooms = options.targets === false ? [roomOne] : [roomOne, roomTwo]
  const mapping = new Map<string, string>([
    ["s1", "r1"],
    ["s2", "r2"],
  ])
  const observers = new Set<() => void>()
  const subscribe =
    options.subscribe ??
    ((listener: () => void) => {
      observers.add(listener)
      return () => {
        observers.delete(listener)
      }
    })
  const fixture = hubFixture()
  fixture.hub.registerSource(catalogSource)
  const definition: AnyConnectorDefinition = defineConnector({
    id: "wiki",
    name: { en: "Wiki" },
    description: { en: "A wiki." },
    icon: { kind: "builtin", name: "book" },
    tools: [
      connectorTools<unknown, undefined>().tool({
        name: "search",
        description: "Search the wiki.",
        parameters: { query: { type: "string", required: true } },
        permission: { default: "allow" },
        preview: () => ({ title: "Search", fields: [] }),
        execute: async (args) => ({ text: `found ${args.query}` }),
      }),
    ],
  })
  fixture.hub.registerConnector(definition)
  const kind: TargetKind = targetKind({
    id: "room",
    targets: rooms,
    subscribe,
    surface: {
      kind: "host",
      targetOfSession(sessionId) {
        const room = mapping.get(sessionId)
        if (room === undefined) return { kind: "none" }
        if (!rooms.some((candidate) => candidate.id === room)) {
          return { kind: "refused", reason: { en: "this session is in a room that is gone" } }
        }
        return { kind: "target", target: { kind: "room", id: room } }
      },
    },
  })
  const handle = fixture.hub.registerTargetKind(kind)
  const add = async () => {
    const isGlobal = options.scope !== "room"
    return addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind: handle,
        bot1: roomOne,
        bot2: roomTwo,
        wiki: definition,
        catalog: undefined as never,
      },
      "wiki",
      isGlobal ? { kind: "global" } : { kind: "target", target: { kind: "room", id: "r1" } },
      isGlobal ? { initially: { room: true } } : { base: emptyValues() },
    )
  }
  return {
    fixture,
    hub: fixture.hub,
    handle,
    add,
    mapping,
    setRooms(next: readonly TargetView[]) {
      rooms = [...next]
    },
    notify() {
      for (const listener of [...observers]) listener()
    },
  }
}

describe("Host target surfaces", () => {
  it("registers one Host tool per offered name and shows it only for mapped sessions", async () => {
    const s = setup({ scope: "room" })
    await s.add()
    const { mount, mounted } = fakeMount()
    expect(() => s.handle.surface(roomOne)).toThrow("has a host surface")
    const unmount = s.fixture.runtime.mountHostSurface("room", mount)
    expect([...mounted.keys()]).toEqual(["wiki_search"])
    const definition = mounted.get("wiki_search")?.definition
    expect(definition).toMatchObject({
      name: "wiki_search",
      description: "Search the wiki. (Wiki)",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    })
    expect(mounted.get("wiki_search")?.available({ id: "s1" } as never)).toBe(true)
    expect(mounted.get("wiki_search")?.available({ id: "s2" } as never)).toBe(false)
    expect(mounted.get("wiki_search")?.available({ id: "unknown" } as never)).toBe(false)
    const exec = {
      agent: { id: "s1" },
      callId: "c1",
      signal: new AbortController().signal,
    } as never
    const result = await definition?.execute({ query: "x" }, exec)
    expect(result).toMatchObject({ text: "found x" })
    await expect(
      definition?.execute({ query: "x" }, {
        agent: { id: "s2" },
        callId: "c1",
        signal: new AbortController().signal,
      } as never),
    ).rejects.toThrow("wiki_search is not available for room r2 now")
    unmount()
    expect(mounted.size).toBe(0)
  })

  it("registers one tool for the same name offered by several targets", async () => {
    const s = setup({ scope: "global" })
    await s.add()
    const { mount, mounted } = fakeMount()
    const unmount = s.fixture.runtime.mountHostSurface("room", mount)
    expect([...mounted.keys()]).toEqual(["wiki_search"])
    expect(mounted.get("wiki_search")?.available({ id: "s1" } as never)).toBe(true)
    expect(mounted.get("wiki_search")?.available({ id: "s2" } as never)).toBe(true)
    unmount()
  })

  it("re-registers a tool when its may-ask note changes and removes it when disabled", async () => {
    const s = setup()
    const entry = await s.add()
    const { mount, mounted } = fakeMount()
    const unmount = s.fixture.runtime.mountHostSurface("room", mount)
    const first = mounted.get("wiki_search")
    expect(first?.definition.description).toBe("Search the wiki. (Wiki)")
    await s.hub.entries.setOverride(roomOne, entry.id, {
      permissions: { search: { permission: "ask" } },
    })
    const second = mounted.get("wiki_search")
    expect(second).not.toBe(first)
    expect(second?.definition.description).toBe(
      "Search the wiki. (Wiki) Before it runs, it may ask the user for approval.",
    )
    expect(first?.disposed).toBe(true)
    await s.hub.entries.remove(entry.id)
    expect(mounted.size).toBe(0)
    unmount()
  })

  it("refreshes availability when the target kind changes its session mapping", async () => {
    const s = setup()
    await s.add()
    const { mount, mounted } = fakeMount()
    const unmount = s.fixture.runtime.mountHostSurface("room", mount)
    expect(mounted.get("wiki_search")?.available({ id: "s1" } as never)).toBe(true)
    s.setRooms([])
    s.notify()
    expect(mounted.get("wiki_search")?.available({ id: "s1" } as never)).toBe(false)
    unmount()
  })

  it("provides per-agent visibility through the DSH AgentToolRegistry provider", async () => {
    const s = setup({ scope: "room" })
    await s.add()
    const hostTools = new HostAgentTools()
    const unmount = s.fixture.runtime.mountHostSurface("room", {
      register: (definition, offered) => hostTools.register(definition, offered),
      batch: (work) => hostTools.batch(work),
      refreshAll: () => {
        hostTools.refreshAll()
      },
    })
    const agentOne = { id: "s1" } as never
    const agentTwo = { id: "s2" } as never
    hostTools.refresh(agentOne)
    hostTools.refresh(agentTwo)
    expect(hostTools.entries.getAll().map((definition) => definition.name)).toEqual(["wiki_search"])
    expect(hostTools.entries.get("wiki_search", agentOne)?.name).toBe("wiki_search")
    expect(hostTools.entries.get("wiki_search", agentTwo)).toBeUndefined()
    unmount()
  })
})
