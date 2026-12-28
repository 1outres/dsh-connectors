import type { ConnectorConnection, ConnectorJson } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import type { LettuceMeetAccess } from "../../src/lettucemeet/host/access"
import {
  CURSOR_RESET_MESSAGE,
  POLL_SCHEDULED,
  RESPONSE_ADDED,
  RESPONSE_CHANGED,
  RESPONSE_REMOVED,
} from "../../src/lettucemeet/host/model/events"
import { type LettuceMeetSetup, lettucemeetSetup } from "./support/setup"

async function pollOnce(setup: LettuceMeetSetup, cursor: ConnectorJson | undefined) {
  const events = setup.connector.events
  if (events === undefined) throw new Error("no event source")
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const opened = await setup.open(record, new AbortController().signal)
  try {
    return await events.poll(
      {
        connection: opened.connection as ConnectorConnection<LettuceMeetAccess>,
        signal: new AbortController().signal,
        settings: {},
      },
      cursor,
    )
  } finally {
    await opened.release()
  }
}

describe("LettuceMeet events", () => {
  it("starts with a baseline and reports answers added, changed and removed", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({
      title: "Team sync",
      pollDates: ["2026-01-12"],
      timeZone: "Asia/Tokyo",
    })
    const baseline = await pollOnce(setup, undefined)
    expect(baseline.events).toEqual([])
    const bob = setup.fake.addResponse(poll.id, {
      user: {
        __typename: "User",
        id: setup.fake.other.id,
        name: setup.fake.other.name,
        email: setup.fake.other.email,
      },
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    const added = await pollOnce(setup, baseline.cursor)
    expect(added.events.map((event) => event.kind)).toEqual([RESPONSE_ADDED])
    expect(added.events[0]).toMatchObject({
      ref: {
        poll_id: poll.id,
        poll_url: `https://lettucemeet.com/l/${poll.id}`,
        response_id: bob.id,
      },
    })
    expect(added.events[0]?.own).toBeUndefined()
    expect(JSON.stringify(added)).not.toContain("bob@example.com")
    setup.fake.changeResponse(poll.id, bob.id, [
      { start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T04:00:00.000Z" },
    ])
    const changed = await pollOnce(setup, added.cursor)
    expect(changed.events.map((event) => event.kind)).toEqual([RESPONSE_CHANGED])
    setup.fake.removeResponse(poll.id, bob.id)
    const removed = await pollOnce(setup, changed.cursor)
    expect(removed.events.map((event) => event.kind)).toEqual([RESPONSE_REMOVED])
    expect(removed.events[0]?.summary).toContain("Bob")
  })

  it("marks this account's answer as own and leaves the poll's other answers out", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const mine = setup.fake.addPoll({ title: "Mine" })
    const theirs = setup.fake.addPoll({
      title: "Theirs",
      ownerId: setup.fake.other.id,
    })
    setup.fake.addResponse(theirs.id, {
      user: { __typename: "User", id: "user-owner", name: "Alice" },
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    const baseline = await pollOnce(setup, undefined)
    expect(Object.keys((baseline.cursor as { polls: Record<string, unknown> }).polls)).toEqual([
      mine.id,
    ])
    setup.fake.addResponse(mine.id, {
      user: { __typename: "User", id: "user-owner", name: "Alice" },
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    const added = await pollOnce(setup, baseline.cursor)
    expect(added.events).toHaveLength(1)
    expect(added.events[0]).toMatchObject({ kind: RESPONSE_ADDED, own: true })
  })

  it("reports a scheduled time being set and cleared", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({
      title: "Team sync",
      timeZone: "Asia/Tokyo",
      pollDates: ["2026-01-12"],
    })
    const baseline = await pollOnce(setup, undefined)
    setup.fake.schedule(poll.id, "2026-01-12T01:00:00.000Z", "2026-01-12T02:00:00.000Z")
    const set = await pollOnce(setup, baseline.cursor)
    expect(set.events.map((event) => event.kind)).toEqual([POLL_SCHEDULED])
    expect(set.events[0]?.summary).toContain("2026-01-12 10:00–11:00")
    expect(set.events[0]?.own).toBeUndefined()
    setup.fake.schedule(poll.id, null, null)
    const cleared = await pollOnce(setup, set.cursor)
    expect(cleared.events.map((event) => event.kind)).toEqual([POLL_SCHEDULED])
    expect(cleared.events[0]?.summary).toContain("cleared")
  })

  it("drops a poll that disappears, resets a broken cursor with a gap, and reports a missing user", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({ title: "Team sync" })
    const baseline = await pollOnce(setup, undefined)
    setup.fake.polls.delete(poll.id)
    const gone = await pollOnce(setup, baseline.cursor)
    expect(gone.events).toEqual([])
    const reset = await pollOnce(setup, { v: 2 })
    expect(reset.events).toEqual([])
    expect(reset.gap).toBe(CURSOR_RESET_MESSAGE)
    setup.fake.failNext("LettuceMeetWatch", {
      status: 200,
      body: { data: { currentUser: null } },
    })
    await expect(pollOnce(setup, reset.cursor)).rejects.toThrow(/session token/u)
  })
})
