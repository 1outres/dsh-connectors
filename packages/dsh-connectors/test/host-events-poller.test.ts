import { describe, expect, it } from "vitest"
import type {
  ConnectorAccountRule,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorSettingValues,
} from "../src/contract"
import { streamKeyOf } from "../src/host/events/domain"
import { createEventPoller, type EventStreamSpec } from "../src/host/events/poller"
import type { EventReceive, EventStore } from "../src/host/events/store"
import { fakeClock } from "./support/clock"
import { fakeConnections } from "./support/connections"

const rule: ConnectorAccountRule = {
  kind: "oauth",
  provider: "acme",
  scopes: ["feed.read"],
}

const source = (seen: {
  readonly settings: ConnectorSettingValues[]
  readonly cursors: (ConnectorJson | undefined)[]
}): ConnectorEventSource<unknown> => ({
  kinds: [{ kind: "feed.item", label: { en: "New item" } }],
  urgency: "immediate",
  intervalMs: 60_000,
  async poll(input, cursor) {
    seen.settings.push(input.settings)
    seen.cursors.push(cursor)
    const next = typeof cursor === "number" ? cursor + 1 : 1
    return { events: [], cursor: next }
  },
})

function setup() {
  const clock = fakeClock()
  const connections = fakeConnections({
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
    ],
  })
  const streams = new Map<
    string,
    {
      readonly entryId: string
      readonly connectionId: string
      readonly connector: string
      readonly cursor: ConnectorJson
      readonly lastSeq: number
      readonly updatedAt: number
    }
  >()
  const received: EventReceive[] = []
  const store: EventStore = {
    stream(entryId, connectionId) {
      return streams.get(streamKeyOf(entryId, connectionId))
    },
    streams: () => [...streams.values()],
    read: () => ({ records: [], next: 0, gap: false }),
    async receive(input) {
      received.push(input)
      streams.set(streamKeyOf(input.stream.entryId, input.stream.connectionId), {
        entryId: input.stream.entryId,
        connectionId: input.stream.connectionId,
        connector: input.connector,
        cursor: input.cursor,
        lastSeq: 0,
        updatedAt: clock.now(),
      })
      return []
    },
    async drop(entryId, connectionId) {
      streams.delete(streamKeyOf(entryId, connectionId))
    },
    async prune() {
      return []
    },
  }
  const poller = createEventPoller({
    store,
    gateway: connections.gateway,
    now: clock.now,
    later: clock.later,
    warn: () => {},
    onChange: () => {},
    wanted: (_stream, events) => events,
    delivered: () => {},
  })
  const spec = (
    settings: ConnectorSettingValues,
    eventSource: ConnectorEventSource<unknown>,
  ): EventStreamSpec => ({
    entryId: "entry-1",
    connectionId: "c1",
    connector: "feed",
    rule,
    source: eventSource,
    settings,
  })
  const key = streamKeyOf("entry-1", "c1")
  const sync = (next: EventStreamSpec): void => {
    poller.sync(new Map([[key, next]]))
  }
  return { clock, connections, received, poller, spec, sync }
}

describe("the event poller settings", () => {
  it("passes the settings of the stream spec to every poll", async () => {
    const s = setup()
    const seen = {
      settings: [] as ConnectorSettingValues[],
      cursors: [] as (ConnectorJson | undefined)[],
    }
    const eventSource = source(seen)
    const settings = { projects: "help-jp", watch: true }
    s.sync(s.spec(settings, eventSource))
    await s.clock.flush()
    expect(seen.settings).toEqual([settings])
    expect(seen.cursors).toEqual([undefined])
    await s.clock.advance(60_000)
    expect(seen.settings).toEqual([settings, settings])
    expect(seen.cursors).toEqual([undefined, 1])
    s.poller.dispose()
  })

  it("restarts the loop with new settings and keeps the stored cursor", async () => {
    const s = setup()
    const seen = {
      settings: [] as ConnectorSettingValues[],
      cursors: [] as (ConnectorJson | undefined)[],
    }
    const eventSource = source(seen)
    s.sync(s.spec({ projects: "help-jp" }, eventSource))
    await s.clock.flush()
    expect(seen.cursors).toEqual([undefined])
    s.sync(s.spec({ projects: "other" }, eventSource))
    await s.clock.flush()
    expect(seen.settings).toEqual([{ projects: "help-jp" }, { projects: "other" }])
    expect(seen.cursors).toEqual([undefined, 1])
    await s.clock.advance(60_000)
    expect(seen.settings.at(-1)).toEqual({ projects: "other" })
    expect(seen.cursors).toEqual([undefined, 1, 2])
    s.poller.dispose()
  })

  it("keeps the loop when the settings values did not change", async () => {
    const s = setup()
    const seen = {
      settings: [] as ConnectorSettingValues[],
      cursors: [] as (ConnectorJson | undefined)[],
    }
    const eventSource = source(seen)
    s.sync(s.spec({ projects: "help-jp", watch: true }, eventSource))
    await s.clock.flush()
    s.sync(s.spec({ watch: true, projects: "help-jp" }, eventSource))
    await s.clock.flush()
    expect(seen.cursors).toEqual([undefined])
    await s.clock.advance(60_000)
    expect(seen.cursors).toEqual([undefined, 1])
    s.poller.dispose()
  })
})
