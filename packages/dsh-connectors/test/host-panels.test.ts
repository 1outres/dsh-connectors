import { describe, expect, it, vi } from "vitest"
import {
  type AnyConnectorDefinition,
  type CapabilityKey,
  type ConnectorContext,
  type ConnectorHub,
  type ConnectorJson,
  type ConnectorStatus,
  connectorStream,
  connectorTools,
  defineConnector,
  type ProcessSpawn,
} from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import { connectionInfo, fakeConnections } from "./support/connections"
import { addCatalogEntry, emptyValues, hubFixture, target, targetKind, tool } from "./support/hub"

const bot = target("b1")

const panel = {
  title: { en: "Screen", ja: "画面" },
  icon: { kind: "builtin" as const, name: "desktop" },
  presentation: "side" as const,
  streams: [
    connectorStream<{ say: string }>({
      name: "view",
      parse(item) {
        if (
          typeof item !== "object" ||
          item === null ||
          typeof (item as { say?: unknown }).say !== "string"
        ) {
          throw new Error("not a say item")
        }
        return item as { say: string }
      },
      async *open(run) {
        for await (const item of run.uplink) yield { echo: item.say }
      },
    }),
  ],
}

const plainStatus = (text: string, tone: ConnectorStatus["tone"]): ConnectorStatus => ({
  text: { en: text },
  tone,
})

function setup() {
  const fixture = hubFixture()
  fixture.hub.registerSource(catalogSource)
  const kind = fixture.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot] }))
  const add = (
    definition: AnyConnectorDefinition,
    initially: Record<string, boolean> = { bot: true },
  ) => {
    fixture.hub.registerConnector(definition)
    return addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: definition,
        catalog: undefined as never,
      },
      definition.id,
      { kind: "global" },
      { initially },
    )
  }
  return { fixture, hub: fixture.hub, kind, add }
}

const waitingStream = (name: string) =>
  connectorStream<{ say: string }>({
    name,
    parse(item) {
      return item as { say: string }
    },
    async *open(run) {
      yield { open: name }
      await new Promise<void>((resolve) => {
        if (run.signal.aborted) {
          resolve()
          return
        }
        run.signal.addEventListener("abort", () => resolve(), { once: true })
      })
    },
  })

const waitingPanel = {
  title: { en: "Screen", ja: "画面" },
  icon: { kind: "builtin" as const, name: "desktop" },
  presentation: "side" as const,
  streams: [waitingStream("view"), waitingStream("audio")],
}

const waitingConnector = (
  id: string,
  over: Partial<Parameters<typeof defineConnector>[0]> = {},
): AnyConnectorDefinition =>
  defineConnector({
    id,
    name: { en: id },
    description: { en: `The ${id} connector.` },
    icon: { kind: "builtin", name: "book" },
    tools: [tool("search")],
    panel: waitingPanel,
    ...over,
  })

async function* emptyUplink(): AsyncGenerator<ConnectorJson> {}

const openPanelStream = (hub: ConnectorHub, entryId: string, stream = "view") => {
  const abort = new AbortController()
  const iterator = hub.panels
    .open({
      target: bot,
      entryId,
      stream,
      uplink: emptyUplink(),
      signal: abort.signal,
    })
    [Symbol.asyncIterator]()
  return { iterator, abort }
}

describe("panels", () => {
  it("lists only active and ready entries with their panel and status", async () => {
    const s = setup()
    const screen = defineConnector({
      id: "screen",
      name: { en: "Screen" },
      description: { en: "Shows a screen." },
      icon: { kind: "builtin", name: "desktop" },
      tools: [tool("search")],
      panel,
      status: {
        read: () => ({
          ...plainStatus("Busy", "busy"),
          request: { id: "req-1", reason: "Allow this", since: 10 },
          operatedBy: "person" as const,
        }),
        subscribe: () => () => {},
      },
    })
    const entry = await s.add(screen)
    const off = await s.add(
      defineConnector({
        id: "off",
        name: { en: "Off" },
        description: { en: "Off." },
        icon: { kind: "builtin", name: "book" },
        tools: [tool("search")],
        panel,
      }),
      { bot: false },
    )
    const needsAccount = await s.add(
      defineConnector({
        id: "needs_account",
        name: { en: "Needs account" },
        description: { en: "Needs an account." },
        icon: { kind: "builtin", name: "book" },
        accounts: { kind: "secret", provider: "acme" },
        tools: [tool("search")],
        panel,
      }),
    )
    const missingCapability = await s.add(
      defineConnector({
        id: "missing_capability",
        name: { en: "Missing capability" },
        description: { en: "Needs a capability." },
        icon: { kind: "builtin", name: "book" },
        requires: { capabilities: ["files.read"] },
        tools: [tool("search")],
        panel,
      }),
    )
    expect(off.id).toBeDefined()
    expect(needsAccount.id).toBeDefined()
    expect(missingCapability.id).toBeDefined()
    expect(s.hub.panels.list(bot)).toEqual([
      {
        entryId: entry.id,
        connector: "screen",
        title: { en: "Screen", ja: "画面" },
        icon: { kind: "builtin", name: "desktop" },
        presentation: "side",
        streams: ["view"],
        status: {
          text: { en: "Busy" },
          tone: "busy",
          request: { id: "req-1", reason: "Allow this", since: 10 },
          operatedBy: "person",
        },
      },
    ])
  })

  it("notifies when a status source reports a change", async () => {
    const s = setup()
    const listeners = new Set<(target: typeof bot) => void>()
    const screen = defineConnector({
      id: "screen",
      name: { en: "Screen" },
      description: { en: "Shows a screen." },
      icon: { kind: "builtin", name: "desktop" },
      tools: [tool("search")],
      panel,
      status: {
        read: () => plainStatus("Idle", "neutral"),
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
      },
    })
    await s.add(screen)
    const heard = vi.fn()
    const stop = s.hub.panels.subscribe(heard)
    for (const listener of [...listeners]) listener(bot)
    expect(heard).toHaveBeenCalledWith(bot)
    stop()
    for (const listener of [...listeners]) listener(bot)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it("opens a stream with the entry's attachment and capabilities and parses the uplink", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const process: ProcessSpawn = {
      location: "isolated",
      review: () => ({ kind: "allowed" }),
      spawn: async () => {
        throw new Error("test does not spawn")
      },
    }
    const scopes: unknown[] = []
    const kind = fixture.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [bot],
        capabilities: ["process"],
        open: (_key, scope) => {
          scopes.push(scope)
          return process
        },
      }),
    )
    const seen: ConnectorContext[] = []
    const opened: ConnectorContext[] = []
    let attachments = 0
    const screen = defineConnector<unknown, { readonly marker: string }>({
      id: "screen",
      name: { en: "Screen" },
      description: { en: "Shows a screen." },
      icon: { kind: "builtin", name: "desktop" },
      requires: { capabilities: ["process"] },
      tools: [
        connectorTools<unknown, { readonly marker: string }>().schemaTool({
          name: "search",
          description: "Search.",
          inputSchema: { type: "object" },
          permission: { default: "allow" },
          preview: () => ({ title: "Search", fields: [] }),
          execute: async () => ({ text: "search" }),
        }),
      ],
      attachment: {
        async open(context) {
          attachments += 1
          opened.push(context)
          return {
            value: { marker: "att-1" },
            dispose: async () => {},
          }
        },
      },
      panel: {
        title: panel.title,
        icon: panel.icon,
        presentation: panel.presentation,
        streams: [
          connectorStream<{ say: string }, { readonly marker: string }>({
            name: "view",
            parse(item) {
              return item as { say: string }
            },
            async *open(run) {
              seen.push(run)
              for await (const item of run.uplink) {
                yield { echo: item.say, marker: run.attachment.marker }
              }
            },
          }),
        ],
      },
    })
    fixture.hub.registerConnector(screen)
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: screen,
        catalog: undefined as never,
      },
      "screen",
      { kind: "global" },
      { initially: { bot: true } },
    )
    async function* uplink(): AsyncGenerator<ConnectorJson> {
      yield { say: "hi" }
    }
    const items: ConnectorJson[] = []
    for await (const item of fixture.hub.panels.open({
      target: bot,
      entryId: entry.id,
      stream: "view",
      uplink: uplink(),
      signal: new AbortController().signal,
    })) {
      items.push(item)
    }
    expect(items).toEqual([{ echo: "hi", marker: "att-1" }])
    expect(attachments).toBe(1)
    expect(opened[0]?.capability("process")).toBe(process)
    expect(seen[0]?.capability("process")).toBe(process)
    expect(scopes).toHaveLength(2)
    for (const scope of scopes) {
      expect(scope).toMatchObject({
        target: { kind: "bot", id: "b1" },
        entry: { id: entry.id, source: "catalog", connector: "screen" },
      })
    }
  })

  it("ends an open stream when its entry is switched off", async () => {
    const s = setup()
    const entry = await s.add(waitingConnector("screen"))
    const opened = openPanelStream(s.hub, entry.id)
    expect(await opened.iterator.next()).toEqual({ done: false, value: { open: "view" } })
    await s.hub.entries.setOverride(bot, entry.id, { enabled: false })
    expect(await opened.iterator.next()).toEqual({ done: true, value: undefined })
  })

  it("ends an open stream when its entry becomes blocked", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const capabilities: CapabilityKey[] = ["process"]
    const kind = fixture.hub.registerTargetKind(
      targetKind({ id: "bot", targets: [bot], capabilities }),
    )
    const screen = waitingConnector("screen", {
      requires: { capabilities: ["process"] },
    })
    fixture.hub.registerConnector(screen)
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: screen,
        catalog: undefined as never,
      },
      "screen",
      { kind: "global" },
      { initially: { bot: true } },
    )
    const opened = openPanelStream(fixture.hub, entry.id)
    expect(await opened.iterator.next()).toEqual({ done: false, value: { open: "view" } })
    capabilities.splice(0, capabilities.length)
    kind.changed()
    expect(await opened.iterator.next()).toEqual({ done: true, value: undefined })
  })

  it("ends an open stream when readiness leaves ready", async () => {
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test")],
    })
    const fixture = hubFixture({ connections: connections.gateway })
    fixture.hub.registerSource(catalogSource)
    const kind = fixture.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot] }))
    const screen = waitingConnector("screen", {
      accounts: { kind: "oauth", provider: "acme", scopes: ["mail"] },
    })
    fixture.hub.registerConnector(screen)
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: screen,
        catalog: undefined as never,
      },
      "screen",
      { kind: "global" },
      { initially: { bot: true }, base: emptyValues({ accounts: ["c1"] }) },
    )
    const opened = openPanelStream(fixture.hub, entry.id)
    expect(await opened.iterator.next()).toEqual({ done: false, value: { open: "view" } })
    connections.usableIds.delete("c1")
    connections.notify()
    expect(await opened.iterator.next()).toEqual({ done: true, value: undefined })
  })

  it("ends an open stream when its entry is removed", async () => {
    const s = setup()
    const entry = await s.add(waitingConnector("screen"))
    const opened = openPanelStream(s.hub, entry.id)
    expect(await opened.iterator.next()).toEqual({ done: false, value: { open: "view" } })
    await s.hub.entries.remove(entry.id)
    expect(await opened.iterator.next()).toEqual({ done: true, value: undefined })
  })

  it("ends an open stream when its target is removed", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const targets = [bot]
    const kind = fixture.hub.registerTargetKind(targetKind({ id: "bot", targets }))
    const screen = waitingConnector("screen")
    fixture.hub.registerConnector(screen)
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: screen,
        catalog: undefined as never,
      },
      "screen",
      { kind: "global" },
      { initially: { bot: true } },
    )
    const opened = openPanelStream(fixture.hub, entry.id)
    expect(await opened.iterator.next()).toEqual({ done: false, value: { open: "view" } })
    targets.length = 0
    kind.changed()
    expect(await opened.iterator.next()).toEqual({ done: true, value: undefined })
  })

  it("limits concurrent open streams for the same target, entry and stream", async () => {
    const s = setup()
    const entry = await s.add(waitingConnector("screen"))
    const opened = []
    for (let index = 0; index < 8; index += 1) {
      const stream = openPanelStream(s.hub, entry.id)
      expect(await stream.iterator.next()).toEqual({ done: false, value: { open: "view" } })
      opened.push(stream)
    }
    const refused = openPanelStream(s.hub, entry.id)
    await expect(refused.iterator.next()).rejects.toThrow("already has 8 streams open")
    const other = openPanelStream(s.hub, entry.id, "audio")
    expect(await other.iterator.next()).toEqual({ done: false, value: { open: "audio" } })
    await opened[0]?.iterator.return?.()
    const replacement = openPanelStream(s.hub, entry.id)
    expect(await replacement.iterator.next()).toEqual({ done: false, value: { open: "view" } })
    await replacement.iterator.return?.()
    await other.iterator.return?.()
    for (const stream of opened) await stream.iterator.return?.()
  })
})
