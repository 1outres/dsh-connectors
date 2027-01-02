import { describe, expect, it } from "vitest"
import type {
  ConnectorConnection,
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorPoll,
  ConnectorSettingField,
  ConnectorSettingValues,
  EventBatch,
  EventInterest,
  EventStreamRef,
  TargetRef,
  TargetView,
} from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import { createEventStore } from "../src/host/events/store"
import type { ConnectorFeedTables } from "../src/host/feed/domain"
import { CONNECTOR_FEED_DOMAIN } from "../src/host/feed/domain"
import { createWriteQueue } from "../src/host/queue"
import { EVENT_RETENTION_MS } from "../src/shared/events"
import { type FakeClock, fakeClock } from "./support/clock"
import { fakeConnections } from "./support/connections"
import { connector, emptyValues, hubFixture, target, targetKind } from "./support/hub"
import { memoryFacility } from "./support/storage-facility"

const bot = target("b1", "bot")
const second = target("b2", "bot")

const event = (n: number, extra: Partial<ConnectorEvent> = {}): ConnectorEvent => ({
  key: `m${n}`,
  kind: "feed.item",
  occurredAt: 1_000 + n,
  summary: `Item ${n}`,
  ref: { id: n },
  ...extra,
})

const poll = (
  events: readonly ConnectorEvent[],
  cursor: ConnectorJson,
  gap?: string,
): ConnectorPoll => ({
  events,
  cursor,
  ...(gap === undefined ? {} : { gap }),
})

type Script = (
  connection: ConnectorConnection<unknown>,
  cursor: ConnectorJson | undefined,
) => ConnectorPoll | Error | Promise<ConnectorPoll | Error>

const accountsRule = {
  kind: "oauth" as const,
  provider: "acme",
  scopes: ["feed.read"],
}

interface FeedOptions {
  readonly script?: Script
  readonly intervalMs?: number
  readonly accounts?: readonly string[]
  readonly fields?: readonly ConnectorSettingField[]
  readonly settings?: ConnectorSettingValues
  readonly targets?: readonly TargetView[]
  readonly clock?: FakeClock
  readonly connections?: ReturnType<typeof fakeConnections>
  readonly feed?: ConnectorFeedTables
  readonly newId?: () => string
  readonly warn?: (message: string) => void
  readonly scope?: "global" | "target"
  readonly initially?: Readonly<Record<string, boolean>>
  readonly inScope?: ConnectorEventSource<unknown>["inScope"]
}

async function feedSetup(options: FeedOptions = {}) {
  const clock = options.clock ?? fakeClock()
  const connections =
    options.connections ??
    fakeConnections({
      infos: [
        {
          id: "c1",
          provider: "acme",
          method: "oauth",
          services: ["feed"],
          label: "ann@acme.test",
          account: { subject: "c1", email: "ann@acme.test" },
          status: "active",
          createdAt: 1,
          authorizedAt: 1,
        },
        {
          id: "c2",
          provider: "acme",
          method: "oauth",
          services: ["feed"],
          label: "bo@acme.test",
          account: { subject: "c2", email: "bo@acme.test" },
          status: "active",
          createdAt: 1,
          authorizedAt: 1,
        },
      ],
    })
  const polls: {
    readonly connectionId: string
    readonly cursor: ConnectorJson | undefined
    readonly settings: ConnectorSettingValues
  }[] = []
  const script: Script =
    options.script ??
    ((_connection, cursor) =>
      cursor === undefined ? poll([], 1) : poll([event(1), event(2)], Number(cursor) + 1))
  const definition = connector("feed", {
    accounts: accountsRule,
    ...(options.fields === undefined ? {} : { settings: options.fields }),
    events: {
      kinds: [{ kind: "feed.item", label: { en: "New item" } }],
      urgency: "immediate",
      intervalMs: options.intervalMs ?? 60_000,
      ...(options.inScope === undefined ? {} : { inScope: options.inScope }),
      async poll(source, cursor) {
        polls.push({
          connectionId: source.connection.info.id,
          cursor,
          settings: source.settings,
        })
        const result = await script(source.connection, cursor)
        if (result instanceof Error) throw result
        return result
      },
    },
  })
  const fixture = hubFixture({
    now: clock.now,
    later: clock.later,
    connections: connections.gateway,
    ...(options.feed === undefined ? {} : { feed: options.feed }),
    ...(options.newId === undefined ? {} : { newId: options.newId }),
    ...(options.warn === undefined ? {} : { warn: options.warn }),
  })
  fixture.hub.registerSource(catalogSource)
  const targets = options.targets ?? [bot]
  fixture.hub.registerTargetKind(targetKind({ id: "bot", targets }))
  fixture.hub.registerConnector(definition)
  const scope =
    options.scope === "target"
      ? ({ kind: "target", target: targets[0] as TargetRef } as const)
      : ({ kind: "global" } as const)
  const added = await fixture.hub.entries.add({
    source: { id: "catalog", input: { connector: "feed" } },
    scope,
    base: emptyValues({
      accounts: options.accounts ?? ["c1"],
      ...(options.settings === undefined ? {} : { settings: options.settings }),
    }),
    initially: options.initially ?? { bot: true },
  })
  if (!added.ok) throw new Error(JSON.stringify(added.refusal))
  const entry = added.entry
  const interests: EventInterest[] = targets.map((item) => ({
    target: { kind: item.kind, id: item.id },
    entryId: entry.id,
  }))
  const batches: EventBatch[] = []
  const subscription = {
    targetKind: "bot",
    interests: () => interests,
    deliver: (batch: EventBatch) => {
      batches.push(batch)
    },
  }
  const disposeSubscription = fixture.hub.events.subscribe(subscription)
  await clock.flush()
  const stream: EventStreamRef = { entryId: entry.id, connectionId: "c1" }
  return {
    fixture,
    hub: fixture.hub,
    clock,
    connections,
    polls,
    entry,
    interests,
    batches,
    subscription,
    stream,
    disposeSubscription,
    async close() {
      await fixture.close()
    },
  }
}

const storedStreams = (feed: ReturnType<typeof hubFixture>["feed"]) =>
  [...feed.streams.entries()].map(([, record]) => record)

const storedRecords = (feed: ReturnType<typeof hubFixture>["feed"]) =>
  [...feed.records.entries()].map(([, record]) => record)

const projectField: ConnectorSettingField = {
  key: "projects",
  kind: "text",
  label: { en: "Projects" },
  agent: { note: "Picked by the owner.", change: "never" },
  maxLength: 100,
  default: "",
}

const watchField: ConnectorSettingField = {
  key: "watch",
  kind: "toggle",
  label: { en: "Watch" },
  agent: { note: "Turns watching on.", change: "free" },
  default: true,
}

describe("the connector event feed", () => {
  it("records a baseline first, then stores new records before the cursor and delivers them", async () => {
    const s = await feedSetup({
      script: (_connection, cursor) =>
        cursor === undefined
          ? poll([event(0)], 1)
          : poll(
              [event(Number(cursor), { own: true }), event(Number(cursor) + 1)],
              Number(cursor) + 1,
            ),
    })
    expect(s.polls).toEqual([{ connectionId: "c1", cursor: undefined, settings: {} }])
    expect(s.batches).toEqual([])
    expect(s.hub.events.read(bot, s.stream, 0, 10)).toEqual({ records: [], next: 0, gap: false })
    expect(s.connections.openings.map((opening) => opening.id)).toEqual(["c1"])
    expect(s.connections.releases).toEqual(["c1"])

    await s.clock.advance(60_000)
    expect(s.polls.map((item) => item.cursor)).toEqual([undefined, 1])
    const read = s.hub.events.read(bot, s.stream, 0, 10)
    expect(read.records.map((record) => record.seq)).toEqual([1, 2])
    expect(read.records.map((record) => record.event.key)).toEqual(["m1", "m2"])
    expect(read.records[0]?.event.own).toBe(true)
    expect(read.records[0]?.stream).toEqual(s.stream)
    expect(read.records[0]?.connector).toBe("feed")
    expect(read.records[0]?.receivedAt).toBe(s.clock.now())
    expect(read.next).toBe(2)
    expect(read.gap).toBe(false)
    expect(s.batches).toHaveLength(1)
    expect(s.batches[0]?.target).toEqual({ kind: bot.kind, id: bot.id })
    expect(s.batches[0]?.records.map((record) => record.seq)).toEqual([1, 2])
    const view = s.hub.events.streams(bot).find((item) => item.stream.connectionId === "c1")
    expect(view).toMatchObject({ connector: "feed", health: { state: "ok", at: s.clock.now() } })
    expect(s.connections.openings).toHaveLength(2)
    expect(s.connections.releases).toEqual(["c1", "c1"])
    await s.close()
  })

  it("polls each entry and connection once but delivers one batch per target interest", async () => {
    const s = await feedSetup({ targets: [bot, second] })
    expect(s.polls).toHaveLength(1)
    await s.clock.advance(60_000)
    expect(s.polls).toHaveLength(2)
    expect(s.batches.map((batch) => batch.target)).toEqual([
      { kind: bot.kind, id: bot.id },
      { kind: second.kind, id: second.id },
    ])
    for (const batch of s.batches) {
      expect(batch.records.map((record) => record.seq)).toEqual([1, 2])
    }
    await s.close()
  })

  it("passes the entry's own settings with defaults to every poll", async () => {
    const s = await feedSetup({
      fields: [projectField, watchField],
      settings: { projects: "help-jp" },
    })
    expect(s.polls[0]?.settings).toEqual({ projects: "help-jp", watch: true })
    await s.clock.advance(60_000)
    expect(s.polls[1]?.settings).toEqual({ projects: "help-jp", watch: true })
    await s.close()
  })

  it("restarts the loop with new entry settings and keeps the stored cursor", async () => {
    const s = await feedSetup({
      fields: [projectField],
      settings: { projects: "help-jp" },
      script: (_connection, cursor) => poll([], cursor === undefined ? 1 : Number(cursor) + 1),
    })
    expect(s.polls).toEqual([
      { connectionId: "c1", cursor: undefined, settings: { projects: "help-jp" } },
    ])
    await s.clock.advance(60_000)
    expect(s.polls.at(-1)?.cursor).toBe(1)
    const changed = await s.hub.entries.setBase(
      s.entry.id,
      emptyValues({ accounts: ["c1"], settings: { projects: "other" } }),
    )
    expect(changed.ok).toBe(true)
    await s.clock.flush()
    expect(s.polls).toHaveLength(3)
    expect(s.polls.at(-1)).toEqual({
      connectionId: "c1",
      cursor: 2,
      settings: { projects: "other" },
    })
    await s.clock.advance(60_000)
    expect(s.polls.at(-1)?.settings).toEqual({ projects: "other" })
    await s.close()
  })

  it("ignores a target settings override and does not restart the loop for it", async () => {
    const s = await feedSetup({
      fields: [projectField, watchField],
      settings: { projects: "help-jp" },
    })
    expect(s.polls).toHaveLength(1)
    const changed = await s.hub.entries.setOverride(bot, s.entry.id, {
      settings: { projects: "other" },
    })
    expect(changed.ok).toBe(true)
    await s.clock.flush()
    expect(s.polls).toHaveLength(1)
    await s.clock.advance(60_000)
    expect(s.polls).toHaveLength(2)
    expect(s.polls.at(-1)?.settings).toEqual({ projects: "help-jp", watch: true })
    await s.close()
  })

  it("gives each target only the events in the scope of its own settings", async () => {
    const s = await feedSetup({
      targets: [bot, second],
      fields: [projectField],
      inScope: (item, settings) => settings.projects === "" || settings.projects === item.key,
      script: (_connection, cursor) =>
        cursor === undefined ? poll([], 1) : poll([event(1), event(2), event(3)], 2),
    })
    const changed = await s.hub.entries.setOverride(second, s.entry.id, {
      settings: { projects: "m2" },
    })
    expect(changed.ok).toBe(true)
    await s.clock.advance(60_000)
    expect(
      s.batches.map((batch) => [
        batch.target.id,
        batch.stream,
        batch.records.map((record) => record.event.key),
      ]),
    ).toEqual([
      ["b1", s.stream, ["m1", "m2", "m3"]],
      ["b2", s.stream, ["m2"]],
    ])
    const all = s.hub.events.read(bot, s.stream, 0, 10)
    expect(all.records.map((record) => record.event.key)).toEqual(["m1", "m2", "m3"])
    const scoped = s.hub.events.read(second, s.stream, 0, 10)
    expect(scoped.records.map((record) => record.event.key)).toEqual(["m2"])
    expect(scoped.next).toBe(3)
    await s.close()
  })

  it("does not store events that no interested target has in its scope", async () => {
    const s = await feedSetup({ inScope: () => false })
    await s.clock.advance(60_000)
    expect(s.batches).toEqual([])
    expect(storedRecords(s.fixture.feed)).toEqual([])
    expect(s.hub.events.read(bot, s.stream, 0, 1)).toEqual({ records: [], next: 0, gap: false })
    await s.close()
  })

  it("tells a target about a batch that only another target has in scope, so it can move its mark", async () => {
    const s = await feedSetup({
      targets: [bot, second],
      fields: [projectField],
      inScope: (item, settings) => settings.projects === item.key,
    })
    await s.hub.entries.setOverride(second, s.entry.id, { settings: { projects: "m2" } })
    await s.clock.advance(60_000)
    expect(storedRecords(s.fixture.feed).map((record) => record.event.key)).toEqual(["m2"])
    expect(s.batches.map((batch) => [batch.target.id, batch.records.length])).toEqual([
      ["b1", 0],
      ["b2", 1],
    ])
    expect(s.hub.events.read(bot, s.stream, 0, 1)).toEqual({ records: [], next: 1, gap: false })
    await s.close()
  })

  it("reads nothing for a target whose entry is off and keeps its place", async () => {
    const s = await feedSetup()
    await s.clock.advance(60_000)
    await s.hub.entries.setOverride(bot, s.entry.id, { enabled: false })
    expect(s.hub.events.read(bot, s.stream, 0, 10)).toEqual({ records: [], next: 0, gap: false })
    await s.close()
  })

  it("keeps polling when a scope check throws", async () => {
    const warnings: string[] = []
    const s = await feedSetup({
      warn: (message) => warnings.push(message),
      inScope: () => {
        throw new Error("bad scope")
      },
    })
    await s.clock.advance(60_000)
    expect(s.batches).toEqual([])
    expect(warnings.some((message) => message.includes("bad scope"))).toBe(true)
    expect(s.hub.events.streams(bot)[0]?.health.state).toBe("ok")
    await s.close()
  })

  it("polls only active entries that receive events and only their effective accounts", async () => {
    const s = await feedSetup({ accounts: ["c1", "c2"] })
    expect(s.polls.map((item) => item.connectionId).sort()).toEqual(["c1", "c2"])
    const override = await s.hub.entries.setOverride(bot, s.entry.id, { accounts: ["c2"] })
    expect(override.ok).toBe(true)
    await s.clock.flush()
    expect(s.hub.events.streams(bot).map((view) => view.stream.connectionId)).toEqual(["c2"])
    const beforeOverridePoll = s.polls.length
    await s.clock.advance(60_000)
    expect(s.polls.slice(beforeOverridePoll).map((item) => item.connectionId)).toEqual(["c2"])
    const off = await s.hub.entries.setOverride(bot, s.entry.id, {
      enabled: false,
      accounts: ["c2"],
    })
    expect(off.ok).toBe(true)
    const beforeOffPoll = s.polls.length
    await s.clock.advance(60_000)
    expect(s.polls).toHaveLength(beforeOffPoll)
    expect(s.hub.events.streams(bot)).toEqual([])
    const on = await s.hub.entries.setOverride(bot, s.entry.id, { enabled: true, accounts: ["c2"] })
    expect(on.ok).toBe(true)
    await s.clock.flush()
    expect(s.hub.events.streams(bot).map((view) => view.stream.connectionId)).toEqual(["c2"])
    await s.close()
  })

  it("stops and drops a stream when its connection leaves every entry", async () => {
    const s = await feedSetup()
    await s.clock.advance(60_000)
    expect(s.hub.events.read(bot, s.stream, 0, 10).records).toHaveLength(2)
    expect(storedStreams(s.fixture.feed)).toHaveLength(1)
    const changed = await s.hub.entries.setBase(s.entry.id, emptyValues({ accounts: [] }))
    expect(changed.ok).toBe(true)
    await s.clock.flush()
    expect(storedStreams(s.fixture.feed)).toEqual([])
    expect(storedRecords(s.fixture.feed)).toEqual([])
    expect(s.hub.events.read(bot, s.stream, 0, 10)).toEqual({ records: [], next: 0, gap: false })
    const before = s.polls.length
    await s.clock.advance(60_000)
    expect(s.polls).toHaveLength(before)
    await s.close()
  })

  it("drops a stream when its entry is removed", async () => {
    const s = await feedSetup()
    await s.clock.advance(60_000)
    expect(storedStreams(s.fixture.feed)).toHaveLength(1)
    await s.hub.entries.remove(s.entry.id)
    await s.clock.flush()
    expect(storedStreams(s.fixture.feed)).toEqual([])
    expect(storedRecords(s.fixture.feed)).toEqual([])
    await s.close()
  })

  it("keeps a stream's records and cursor while no subscription is interested", async () => {
    const s = await feedSetup()
    await s.clock.advance(60_000)
    s.interests.splice(0)
    s.hub.events.interestsChanged("bot")
    await s.clock.flush()
    expect(storedStreams(s.fixture.feed)).toHaveLength(1)
    expect(s.hub.events.read(bot, s.stream, 0, 10).records).toHaveLength(2)
    expect(s.hub.events.streams(bot)[0]?.health).toEqual({ state: "idle" })
    const before = s.polls.length
    await s.clock.advance(120_000)
    expect(s.polls).toHaveLength(before)
    const reconnected = s.hub.events.read(bot, s.stream, 0, 10)
    expect(reconnected.records).toHaveLength(2)
    await s.close()
  })

  it("stops polling while its connection is unusable and resumes when it is usable again", async () => {
    const s = await feedSetup()
    await s.clock.advance(60_000)
    const connection = s.connections.infos.get("c1")
    if (connection === undefined) throw new Error("the connection is missing")
    s.connections.close("c1")
    await s.clock.flush()
    expect(s.hub.events.streams(bot)).toEqual([])
    const before = s.polls.length
    await s.clock.advance(60_000)
    expect(s.polls).toHaveLength(before)
    expect(storedStreams(s.fixture.feed)).toHaveLength(1)
    expect(s.hub.events.read(bot, s.stream, 0, 10).records).toHaveLength(2)
    s.connections.infos.set("c1", connection)
    s.connections.usableIds.add("c1")
    s.connections.notify()
    await s.clock.flush()
    expect(s.polls).toHaveLength(before + 1)
    expect(s.polls.at(-1)?.cursor).toBe(2)
    await s.close()
  })

  it("reports a failure, retries with backoff and keeps the cursor until a poll works", async () => {
    let fail = true
    const warnings: string[] = []
    const s = await feedSetup({
      warn: (message) => warnings.push(message),
      script: (_connection, cursor) =>
        cursor !== undefined && fail
          ? new Error("503 from the service")
          : cursor === undefined
            ? poll([], 1)
            : poll([event(1)], 2),
    })
    await s.clock.advance(60_000)
    const failedAt = s.clock.now()
    expect(s.hub.events.streams(bot)[0]?.health).toEqual({
      state: "failed",
      reason: "503 from the service",
      at: failedAt,
      retryAt: failedAt + 5_000,
    })
    expect(s.hub.events.read(bot, s.stream, 0, 10).records).toEqual([])
    expect(s.polls.map((item) => item.cursor)).toEqual([undefined, 1])
    await s.clock.advance(5_000)
    expect(s.polls.map((item) => item.cursor)).toEqual([undefined, 1, 1])
    expect(s.hub.events.streams(bot)[0]?.health).toEqual({
      state: "failed",
      reason: "503 from the service",
      at: failedAt + 5_000,
      retryAt: failedAt + 15_000,
    })
    fail = false
    await s.clock.advance(10_000)
    expect(s.polls.map((item) => item.cursor)).toEqual([undefined, 1, 1, 1])
    expect(
      s.hub.events.read(bot, s.stream, 0, 10).records.map((record) => record.event.key),
    ).toEqual(["m1"])
    expect(s.hub.events.streams(bot)[0]?.health).toEqual({
      state: "ok",
      at: failedAt + 15_000,
    })
    expect(warnings.filter((message) => message.includes("503 from the service"))).toHaveLength(1)
    await s.close()
  })

  it("keeps the latest gap text from the poll on the stream view", async () => {
    const s = await feedSetup({
      script: (_connection, cursor) =>
        cursor === undefined ? poll([], 1) : poll([event(1)], 2, "the history expired"),
    })
    await s.clock.advance(60_000)
    expect(s.hub.events.streams(bot)[0]?.gap).toBe("the history expired")
    await s.clock.advance(60_000)
    expect(s.hub.events.streams(bot)[0]?.gap).toBe("the history expired")
    await s.close()
  })

  it("drops old records by age and reports a gap for reads behind them", async () => {
    const s = await feedSetup({ intervalMs: 24 * 60 * 60_000 })
    await s.clock.advance(24 * 60 * 60_000)
    expect(s.hub.events.read(bot, s.stream, 0, 10).records).toHaveLength(2)
    s.interests.splice(0)
    s.hub.events.interestsChanged("bot")
    await s.clock.advance(EVENT_RETENTION_MS + 2 * 60 * 60_000)
    const read = s.hub.events.read(bot, s.stream, 0, 10)
    expect(read.records).toEqual([])
    expect(read.next).toBe(2)
    expect(read.gap).toBe(true)
    expect(s.hub.events.read(bot, s.stream, 2, 10)).toEqual({ records: [], next: 2, gap: false })
    await s.close()
  })

  it("notifies health listeners and drops their subscription", async () => {
    const s = await feedSetup()
    let calls = 0
    const off = s.hub.events.subscribeHealth(() => {
      calls += 1
    })
    await s.clock.advance(60_000)
    expect(calls).toBeGreaterThan(0)
    const before = calls
    off()
    await s.clock.advance(60_000)
    expect(calls).toBe(before)
    await s.close()
  })

  it("keeps its cursors, records and sequence numbers in the storage domain across runtimes", async () => {
    const facility = memoryFacility()
    const domain = await facility.open<{
      table(name: "streams"): unknown
      table(name: "records"): unknown
      table(name: "inquiries"): unknown
      close(): Promise<void>
    }>(CONNECTOR_FEED_DOMAIN as never)
    const feed = {
      streams: domain.table("streams") as never,
      records: domain.table("records") as never,
      inquiries: domain.table("inquiries") as never,
    }
    const stream = { entryId: "entry-feed", connectionId: "c1" }
    const queue = createWriteQueue()
    const first = createEventStore({
      streams: feed.streams,
      records: feed.records,
      queue,
      now: () => 10_000,
    })
    expect(
      await first.receive({
        stream,
        connector: "feed",
        cursor: 1,
        events: [event(9)],
      }),
    ).toEqual([])
    const stored = await first.receive({
      stream,
      connector: "feed",
      cursor: 2,
      events: [event(1), event(1)],
    })
    expect(stored.map((record) => record.seq)).toEqual([1])
    expect(first.stream(stream.entryId, stream.connectionId)?.cursor).toBe(2)
    const second = createEventStore({
      streams: feed.streams,
      records: feed.records,
      queue,
      now: () => 20_000,
    })
    expect(second.stream(stream.entryId, stream.connectionId)?.cursor).toBe(2)
    expect(second.read(stream, 0, 10, () => true).records.map((record) => record.seq)).toEqual([1])
    const next = await second.receive({
      stream,
      connector: "feed",
      cursor: 3,
      events: [event(1), event(2)],
    })
    expect(next.map((record) => record.seq)).toEqual([2])
    expect(
      second.read(stream, 0, 10, () => true).records.map((record) => record.event.key),
    ).toEqual(["m1", "m2"])
    expect(Object.keys(facility.records("dsh_connector_feed", "streams"))).toHaveLength(1)
    expect(Object.keys(facility.records("dsh_connector_feed", "records"))).toHaveLength(2)
    await domain.close()
  })

  it("keeps delivering to other subscriptions when one delivery throws", async () => {
    const warnings: string[] = []
    const s = await feedSetup({
      warn: (message) => warnings.push(message),
      script: (_connection, cursor) => (cursor === undefined ? poll([], 1) : poll([event(1)], 2)),
    })
    const received: EventBatch[] = []
    s.hub.events.subscribe({
      targetKind: "bot",
      interests: () => [{ target: bot, entryId: s.entry.id }],
      deliver: () => {
        throw new Error("delivery broke")
      },
    })
    s.hub.events.subscribe({
      targetKind: "bot",
      interests: () => [{ target: bot, entryId: s.entry.id }],
      deliver: (batch) => {
        received.push(batch)
      },
    })
    await s.clock.advance(60_000)
    expect(received).toHaveLength(1)
    expect(warnings.some((message) => message.includes("delivery broke"))).toBe(true)
    expect(s.batches).toHaveLength(1)
    await s.close()
  })
})
