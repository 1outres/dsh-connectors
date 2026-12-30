import { describe, expect, it, vi } from "vitest"
import {
  type AnyConnectorDefinition,
  type CapabilityKey,
  type CapabilityScope,
  type ConnectorContext,
  type ConnectorSettingField,
  connectorTools,
  defineConnector,
  type ProcessSpawn,
} from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import { connectionInfo, fakeConnections } from "./support/connections"
import {
  addCatalogEntry,
  emptyValues,
  hubFixture,
  modeField,
  target,
  targetKind,
} from "./support/hub"

const bot = target("b1", "bot")

const plain = (
  id: string,
  options: {
    readonly preparation?: {
      prepare(context: ConnectorContext): Promise<void>
      unprepare?(context: ConnectorContext): Promise<void>
    }
    readonly requires?: readonly string[]
    readonly capabilities?: readonly CapabilityKey[]
    readonly accounts?: AnyConnectorDefinition["accounts"]
    readonly settings?: readonly ConnectorSettingField[]
    readonly attachment?: AnyConnectorDefinition["attachment"]
  } = {},
): AnyConnectorDefinition =>
  defineConnector({
    id,
    name: { en: id },
    description: { en: `The ${id} connector.` },
    icon: { kind: "builtin", name: "book" },
    ...(options.accounts === undefined ? {} : { accounts: options.accounts }),
    ...(options.requires === undefined ? {} : { requires: { connectors: options.requires } }),
    ...(options.capabilities === undefined
      ? {}
      : { requires: { connectors: options.requires, capabilities: options.capabilities } }),
    ...(options.preparation === undefined ? {} : { preparation: options.preparation }),
    ...(options.settings === undefined ? {} : { settings: options.settings }),
    ...(options.attachment === undefined ? {} : { attachment: options.attachment }),
    tools: [
      connectorTools<unknown, undefined>().schemaTool({
        name: "run",
        description: "Run.",
        inputSchema: { type: "object" },
        permission: { default: "allow" },
        preview: () => ({ title: "Run", fields: [] }),
        execute: async () => ({ text: "ran" }),
      }),
    ],
  })

function setup(options: Parameters<typeof hubFixture>[0] = {}) {
  const fixture = hubFixture(options)
  fixture.hub.registerSource(catalogSource)
  const kind = fixture.hub.registerTargetKind(
    targetKind({
      id: "bot",
      targets: [bot],
      capabilities: ["process"],
      open: (key) => {
        if (key !== "process") throw new Error(`no ${key}`)
        const spawn: ProcessSpawn = {
          location: "isolated",
          review: () => ({ kind: "allowed" }),
          spawn: async () => {
            throw new Error("test does not spawn")
          },
        }
        return spawn
      },
    }),
  )
  const add = async (
    definition: AnyConnectorDefinition,
    over: Parameters<typeof addCatalogEntry>[3] = {},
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
      { initially: { bot: true }, ...over },
    )
  }
  return { fixture, hub: fixture.hub, kind, add, consents: fixture.runtime.consents }
}

async function sharedAttachments() {
  const other = target("b2", "bot")
  const targets = [bot, other]
  const disposed: string[] = []
  const fixture = hubFixture()
  const catalog = fixture.hub.registerSource(catalogSource)
  const kind = fixture.hub.registerTargetKind(targetKind({ id: "bot", targets }))
  const add = async (id: string) => {
    const definition = plain(id, {
      attachment: {
        open: async (context) => ({
          value: id,
          dispose: async () => {
            disposed.push(`${context.target.id}/${id}`)
          },
        }),
      },
    })
    fixture.hub.registerConnector(definition)
    const entry = await addCatalogEntry(
      { hub: fixture.hub, fixture, kind, bot1: bot, bot2: other, wiki: definition, catalog },
      id,
      { kind: "global" },
      { initially: { bot: true } },
    )
    for (const owner of [bot, other]) {
      expect(fixture.hub.readiness.readiness(owner, entry.id).state).toBe("ready")
      const outcome = await kind.surface(owner).call({
        sessionId: "s1",
        toolName: `${id}_run`,
        args: {},
        signal: new AbortController().signal,
      })
      expect(outcome).toEqual({ kind: "result", result: { text: "ran" } })
    }
    return entry
  }
  const shared = await add("shared")
  await add("extra")
  return { fixture, hub: fixture.hub, kind, targets, other, shared, disposed }
}

describe("readiness", () => {
  it("releases only the attachment of the target whose entry stops being ready", async () => {
    const s = await sharedAttachments()
    await s.hub.entries.setOverride(bot, s.shared.id, { enabled: false })
    expect(s.hub.readiness.readiness(bot, s.shared.id)).toEqual({ state: "disabled" })
    expect(s.hub.readiness.readiness(s.other, s.shared.id).state).toBe("ready")
    await vi.waitFor(() => expect(s.disposed).toContain("b1/shared"))
    expect(s.disposed).toEqual(["b1/shared"])
    await s.fixture.close()
  })

  it("keeps the attachments of the other targets when a target is gone", async () => {
    const s = await sharedAttachments()
    s.targets.splice(0, 1)
    s.kind.changed()
    expect(s.hub.readiness.readiness(bot, s.shared.id)).toEqual({ state: "disabled" })
    expect(s.hub.readiness.readiness(s.other, s.shared.id).state).toBe("ready")
    await vi.waitFor(() => expect(s.disposed).toHaveLength(2))
    expect([...s.disposed].sort()).toEqual(["b1/extra", "b1/shared"])
    await s.fixture.close()
  })

  it("releases the attachments of every target when the entry is updated or removed", async () => {
    const updated = await sharedAttachments()
    const change = await updated.hub.entries.setInput(updated.shared.id, { connector: "shared" })
    expect(change.ok).toBe(true)
    expect([...updated.disposed].sort()).toEqual(["b1/shared", "b2/shared"])
    await updated.fixture.close()
    const removed = await sharedAttachments()
    await removed.hub.entries.remove(removed.shared.id)
    expect([...removed.disposed].sort()).toEqual(["b1/shared", "b2/shared"])
    await removed.fixture.close()
  })

  it("is disabled when off and ready for an enabled connector without preparation", async () => {
    const s = setup()
    const definition = plain("simple")
    s.hub.registerConnector(definition)
    const entry = await addCatalogEntry(
      {
        hub: s.hub,
        fixture: s.fixture,
        kind: s.kind,
        bot1: bot,
        bot2: bot,
        wiki: definition,
        catalog: undefined as never,
      },
      "simple",
      { kind: "global" },
      { initially: {} },
    )
    expect(s.hub.readiness.readiness(bot, entry.id)).toEqual({ state: "disabled" })
    const switched = await s.hub.entries.setOverride(bot, entry.id, { enabled: true })
    expect(switched.ok).toBe(true)
    expect(s.hub.readiness.readiness(bot, entry.id)).toEqual({
      state: "ready",
      since: 1_000,
    })
    expect(s.hub.readiness.readiness(bot, "missing")).toEqual({ state: "disabled" })
  })

  it("reports blocked resolution blocks with the cause blocked", async () => {
    const s = setup()
    const definition = plain("needs", { capabilities: ["files.read"] })
    const entry = await s.add(definition)
    expect(s.hub.readiness.readiness(bot, entry.id)).toEqual({
      state: "unavailable",
      cause: "blocked",
      reason: "the target lacks the capabilities: files.read",
    })
  })

  it("reports accounts when the rule needs an account and none is usable", async () => {
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test")],
      usable: [],
    })
    const s = setup({ connections: connections.gateway })
    const definition = plain("mail", {
      accounts: { kind: "oauth", provider: "acme", scopes: ["mail"] },
    })
    const entry = await s.add(definition, { base: emptyValues({ accounts: ["c1"] }) })
    expect(s.hub.readiness.readiness(bot, entry.id)).toEqual({
      state: "unavailable",
      cause: "accounts",
      reason:
        "the connector needs an account, and no assigned account can be used now: ann@acme.test (active)",
    })
    connections.usableIds.add("c1")
    expect(s.hub.readiness.readiness(bot, entry.id)).toEqual({ state: "ready", since: 1_000 })
    const none = setup()
    const noneDefinition = plain("mail2", {
      accounts: { kind: "oauth", provider: "acme", scopes: ["mail"] },
    })
    const noneEntry = await none.add(noneDefinition)
    expect(none.hub.readiness.readiness(bot, noneEntry.id)).toEqual({
      state: "unavailable",
      cause: "accounts",
      reason: "the connector needs an account, and no account is assigned",
    })
  })

  it("reports environment when the target kind has a generation but none now", async () => {
    let generation: string | undefined
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const kind = fixture.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [bot],
        generation: () => generation,
      }),
    )
    const definition = plain("env")
    fixture.hub.registerConnector(definition)
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: definition,
        catalog: undefined as never,
      },
      "env",
      { kind: "global" },
      { initially: { bot: true } },
    )
    expect(fixture.hub.readiness.readiness(bot, entry.id)).toEqual({
      state: "unavailable",
      cause: "environment",
      reason: "the environment of bot b1 is not ready",
    })
    generation = "gen-1"
    expect(fixture.hub.readiness.readiness(bot, entry.id)).toEqual({
      state: "ready",
      since: 1_000,
    })
  })

  it("reports the reason given by a generation that is unavailable", async () => {
    let generation: string | { readonly unavailable: string } | undefined = {
      unavailable: "the machine is starting",
    }
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const kind = fixture.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [bot],
        generation: () => generation,
      }),
    )
    const definition = plain("envreason")
    fixture.hub.registerConnector(definition)
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: definition,
        catalog: undefined as never,
      },
      "envreason",
      { kind: "global" },
      { initially: { bot: true } },
    )
    expect(fixture.hub.readiness.readiness(bot, entry.id)).toEqual({
      state: "unavailable",
      cause: "environment",
      reason: "the machine is starting",
    })
    generation = "gen-1"
    expect(fixture.hub.readiness.readiness(bot, entry.id)).toEqual({
      state: "ready",
      since: 1_000,
    })
  })

  it("aborts the capability lifetime when preparation and unpreparation end", async () => {
    const scopes: CapabilityScope[] = []
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const kind = fixture.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [bot],
        capabilities: ["process"],
        open: (_key, scope) => {
          scopes.push(scope)
          const spawn: ProcessSpawn = {
            location: "isolated",
            review: () => ({ kind: "allowed" }),
            spawn: async () => {
              throw new Error("test does not spawn")
            },
          }
          return spawn
        },
      }),
    )
    let unprepares = 0
    const definition = plain("prep", {
      capabilities: ["process"],
      preparation: {
        prepare: async (context) => {
          context.capability("process")
        },
        unprepare: async (context) => {
          unprepares += 1
          context.capability("process")
        },
      },
    })
    fixture.hub.registerConnector(definition)
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: definition,
        catalog: undefined as never,
      },
      "prep",
      { kind: "global" },
      { initially: { bot: true } },
    )
    await vi.waitFor(() =>
      expect(fixture.hub.readiness.readiness(bot, entry.id).state).toBe("ready"),
    )
    const prepared = scopes[0]
    if (prepared === undefined) throw new Error("preparation opened no capability")
    expect(prepared.tool).toBeUndefined()
    expect(prepared.signal.aborted).toBe(false)
    expect(prepared.lifetime).not.toBe(prepared.signal)
    expect(prepared.lifetime.aborted).toBe(true)
    await fixture.hub.entries.setOverride(bot, entry.id, { enabled: false })
    await vi.waitFor(() => {
      fixture.hub.readiness.readiness(bot, entry.id)
      expect(unprepares).toBe(1)
      expect(scopes).toHaveLength(2)
    })
    const unprepared = scopes[1]
    if (unprepared === undefined) throw new Error("unpreparation opened no capability")
    expect(unprepared.tool).toBeUndefined()
    expect(unprepared.lifetime.aborted).toBe(true)
  })

  it("reports consent while a process review request is pending and ready after a grant", async () => {
    const s = setup()
    const definition = plain("mcp", { capabilities: ["process"] })
    const entry = await s.add(definition)
    expect(s.hub.readiness.readiness(bot, entry.id)).toEqual({ state: "ready", since: 1_000 })
    s.consents.request({
      entryId: entry.id,
      digest: "d1",
      argv: ["echo", "hi"],
      cwd: "/work",
      envKeys: ["A"],
    })
    expect(s.hub.readiness.readiness(bot, entry.id)).toEqual({
      state: "unavailable",
      cause: "consent",
      reason: 'the user must allow running "echo hi" for this connector',
    })
    await s.hub.consents.grant(entry.id, "d1")
    expect(s.hub.readiness.readiness(bot, entry.id)).toEqual({ state: "ready", since: 1_000 })
  })

  it("waits in the requirements stage while a required connector is not ready", async () => {
    const s = setup()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const base = plain("base", {
      preparation: {
        prepare: async () => {
          await gate
        },
      },
    })
    const baseEntry = await s.add(base)
    const dependent = plain("dependent", { requires: ["base"] })
    const dependentEntry = await s.add(dependent)
    await vi.waitFor(() => {
      expect(s.hub.readiness.readiness(bot, baseEntry.id).state).toBe("preparing")
    })
    expect(s.hub.readiness.readiness(bot, dependentEntry.id)).toMatchObject({
      state: "preparing",
      stage: { kind: "requirements", connectors: ["base"] },
    })
    release()
    await vi.waitFor(() => {
      expect(s.hub.readiness.readiness(bot, baseEntry.id).state).toBe("ready")
      expect(s.hub.readiness.readiness(bot, dependentEntry.id).state).toBe("ready")
    })
  })

  it("prepares once per generation, settings and ready requirements, and unprepares when disabled", async () => {
    let generation = "g1"
    let prepares = 0
    let unprepares = 0
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const kind = fixture.hub.registerTargetKind(
      targetKind({ id: "bot", targets: [bot], generation: () => generation }),
    )
    const definition = plain("prep", {
      settings: [modeField],
      preparation: {
        prepare: async () => {
          prepares += 1
        },
        unprepare: async () => {
          unprepares += 1
        },
      },
    })
    fixture.hub.registerConnector(definition)
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: bot,
        bot2: bot,
        wiki: definition,
        catalog: undefined as never,
      },
      "prep",
      { kind: "global" },
      { initially: { bot: true } },
    )
    await vi.waitFor(() =>
      expect(fixture.hub.readiness.readiness(bot, entry.id).state).toBe("ready"),
    )
    expect(prepares).toBe(1)
    expect(fixture.hub.readiness.readiness(bot, entry.id)).toMatchObject({ state: "ready" })
    fixture.hub.readiness.readiness(bot, entry.id)
    expect(prepares).toBe(1)
    const changed = await fixture.hub.entries.setBase(
      entry.id,
      emptyValues({ settings: { mode: false } }),
    )
    expect(changed.ok).toBe(true)
    await vi.waitFor(() => {
      fixture.hub.readiness.readiness(bot, entry.id)
      expect(prepares).toBe(2)
    })
    generation = "g2"
    kind.changed()
    await vi.waitFor(() => {
      fixture.hub.readiness.readiness(bot, entry.id)
      expect(prepares).toBe(3)
    })
    await fixture.hub.entries.setOverride(bot, entry.id, { enabled: false })
    await vi.waitFor(() => {
      fixture.hub.readiness.readiness(bot, entry.id)
      expect(unprepares).toBe(1)
    })
    expect(fixture.hub.readiness.readiness(bot, entry.id)).toEqual({ state: "disabled" })
  })

  it("retries a failed preparation and reports the failure", async () => {
    let fail = true
    let prepares = 0
    const s = setup()
    const definition = plain("flaky", {
      preparation: {
        prepare: async () => {
          prepares += 1
          if (fail) throw new Error("not now")
        },
      },
    })
    const entry = await s.add(definition)
    await vi.waitFor(() => {
      expect(s.hub.readiness.readiness(bot, entry.id).state).toBe("failed")
    })
    const failed = s.hub.readiness.readiness(bot, entry.id)
    expect(failed).toMatchObject({ state: "failed", reason: "not now", at: 1_000, retryAt: 6_000 })
    fail = false
    await s.hub.readiness.retry(bot, entry.id)
    await vi.waitFor(() => {
      expect(s.hub.readiness.readiness(bot, entry.id).state).toBe("ready")
    })
    expect(prepares).toBe(2)
  })

  it("notifies readiness listeners and re-runs preparation after a consent grant", async () => {
    const s = setup()
    let prepares = 0
    const seen: string[] = []
    const definition = plain("consented", {
      capabilities: ["process"],
      preparation: {
        prepare: async () => {
          prepares += 1
        },
      },
    })
    const entry = await s.add(definition)
    const off = s.hub.readiness.subscribe((target, entryId) => {
      seen.push(
        `${target.kind}/${target.id}/${entryId}:${s.hub.readiness.readiness(target, entryId).state}`,
      )
    })
    await vi.waitFor(() => expect(s.hub.readiness.readiness(bot, entry.id).state).toBe("ready"))
    expect(prepares).toBe(1)
    s.consents.request({
      entryId: entry.id,
      digest: "d1",
      argv: ["node", "server.js"],
      cwd: "/work",
      envKeys: [],
    })
    expect(s.hub.readiness.readiness(bot, entry.id)).toMatchObject({
      state: "unavailable",
      cause: "consent",
    })
    await s.hub.consents.grant(entry.id, "d1")
    await vi.waitFor(() => {
      expect(s.hub.readiness.readiness(bot, entry.id).state).toBe("ready")
      expect(prepares).toBe(2)
    })
    expect(seen.some((line) => line.includes("unavailable"))).toBe(true)
    off()
  })
})
