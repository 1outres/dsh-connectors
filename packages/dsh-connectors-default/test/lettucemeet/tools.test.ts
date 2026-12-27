import { describe, expect, it } from "vitest"
import {
  actionOf,
  approve,
  decide,
  failureOf,
  fieldsOf,
  lettucemeetSetup,
  run,
} from "./support/setup"

function dataOf<T>(reply: { readonly data: { readonly result?: unknown } }): T {
  return reply.data.result as T
}

interface PollData {
  readonly poll: {
    readonly title: string
    readonly timeZone: string | null
    readonly pollDates: readonly string[]
  }
  readonly responses: readonly {
    readonly id: string
    readonly respondent: { readonly kind: string; readonly name: string; readonly own: boolean }
  }[]
  readonly bestSlots: {
    readonly slots: readonly {
      readonly count: number
      readonly names: readonly string[]
      readonly start: string
      readonly end: string
    }[]
  }
}

interface ListData {
  readonly polls: readonly {
    readonly id: string
    readonly title: string
    readonly relations: readonly string[]
  }[]
  readonly pagination: { readonly total: number }
}

describe("LettuceMeet tool definitions", () => {
  it("allows reading and asks before every write", async () => {
    const setup = await lettucemeetSetup()
    const tools = new Map(setup.connector.tools.map((tool) => [tool.name, tool]))
    expect([...tools.keys()].sort()).toEqual([
      "create_poll",
      "delete_poll",
      "delete_response",
      "get_poll",
      "list_polls",
      "respond",
      "schedule_poll",
      "update_poll",
      "update_response",
    ])
    for (const name of ["get_poll", "list_polls"]) {
      expect(tools.get(name)?.permission.default).toBe("allow")
      expect(tools.get(name)?.readOnly).toBe(true)
      expect(tools.get(name)?.exclusive).toBeUndefined()
    }
    for (const name of [
      "create_poll",
      "update_poll",
      "delete_poll",
      "respond",
      "update_response",
      "delete_response",
      "schedule_poll",
    ]) {
      expect(tools.get(name)?.permission.default).toBe("ask")
      expect(tools.get(name)?.readOnly).toBe(false)
    }
    expect(tools.get("update_poll")?.exclusive).toBe("poll-write")
    expect(tools.get("delete_poll")?.exclusive).toBe("poll-write")
    expect(tools.get("respond")?.exclusive).toBe("poll-write")
    expect(tools.get("update_response")?.exclusive).toBe("poll-write")
    expect(tools.get("delete_response")?.exclusive).toBe("poll-write")
    expect(tools.get("schedule_poll")?.exclusive).toBe("poll-write")
    expect(tools.get("create_poll")?.exclusive).toBeUndefined()
  })
})

describe("reading LettuceMeet polls", () => {
  it("shows answers and best ranges by name, without email addresses", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({
      title: "Team sync",
      pollDates: ["2026-01-12"],
      pollStartTime: "09:00:00.000Z",
      pollEndTime: "12:00:00.000Z",
      timeZone: "Asia/Tokyo",
    })
    setup.fake.addResponse(poll.id, {
      user: {
        __typename: "User",
        id: setup.fake.other.id,
        name: setup.fake.other.name,
        email: setup.fake.other.email,
      },
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T03:00:00.000Z" }],
    })
    const reply = await run(setup, "get_poll", { poll: poll.id })
    const result = dataOf<PollData>(reply)
    expect(reply.actionId).toBeUndefined()
    expect(reply.text).toContain("Poll: Team sync")
    expect(reply.text).toContain("Time window: 09:00–12:00 (Asia/Tokyo)")
    expect(reply.text).toContain("2026-01-12 09:00–12:00 · 1 of 1: Bob")
    expect(reply.text).not.toContain("bob@example.com")
    expect(result.poll.pollDates).toEqual(["2026-01-12"])
    expect(result.responses[0]).toMatchObject({
      respondent: { kind: "user", name: "Bob", own: false },
    })
    expect(result.bestSlots.slots[0]).toMatchObject({
      count: 1,
      names: ["Bob"],
      start: "2026-01-12T00:00:00.000Z",
      end: "2026-01-12T03:00:00.000Z",
    })
    expect(JSON.stringify(result)).not.toContain("bob@example.com")
    const pollCall = setup.fake.calls.find((call) => call.operationName === "LettuceMeetPoll")
    expect(pollCall?.query).not.toContain("email")
  })

  it("needs a time zone only when the poll has none and the connector has none", async () => {
    const without = await lettucemeetSetup()
    await without.ready()
    const poll = without.fake.addPoll({ title: "No zone", timeZone: null })
    await expect(run(without, "get_poll", { poll: poll.id })).rejects.toThrow(
      /A time zone is needed/u,
    )
    const withSetting = await lettucemeetSetup()
    await withSetting.ready(undefined, { timezone: "Asia/Tokyo" })
    const second = withSetting.fake.addPoll({ title: "From setting", timeZone: null })
    const result = dataOf<PollData>(await run(withSetting, "get_poll", { poll: second.id }))
    expect(result.poll.timeZone).toBeNull()
    const reply = await run(withSetting, "get_poll", { poll: second.id })
    expect(reply.text).toContain("Time zone: Asia/Tokyo (from the connector)")
  })

  it("lists created and answered polls, and lets the caller pick one kind", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    setup.fake.addPoll({ title: "Mine", pollDates: ["2026-01-12"] })
    const theirs = setup.fake.addPoll({
      title: "Theirs",
      pollDates: ["2026-01-13"],
      ownerId: setup.fake.other.id,
    })
    setup.fake.addResponse(theirs.id, {
      user: { __typename: "User", id: "user-owner", name: "Alice" },
      availabilities: [{ start: "2026-01-13T00:00:00.000Z", end: "2026-01-13T01:00:00.000Z" }],
    })
    const all = dataOf<ListData>(await run(setup, "list_polls", {}))
    expect(all.pagination.total).toBe(2)
    expect(Object.fromEntries(all.polls.map((poll) => [poll.title, [...poll.relations]]))).toEqual({
      Mine: ["created"],
      Theirs: ["responded"],
    })
    const created = dataOf<ListData>(await run(setup, "list_polls", { kind: "created" }))
    expect(created.polls.map((poll) => poll.title)).toEqual(["Mine"])
    const responded = dataOf<ListData>(await run(setup, "list_polls", { kind: "responded" }))
    expect(responded.polls.map((poll) => poll.title)).toEqual(["Theirs"])
  })
})

describe("changing LettuceMeet polls", () => {
  it("creates a poll after approval and uses the connector time zone when no argument is given", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready(undefined, { timezone: "Asia/Tokyo" })
    const reply = await run(setup, "create_poll", {
      title: "New poll",
      description: "Hello",
      dates: ["2026-01-13"],
      start_time: "10:00",
      end_time: "12:00",
      type: "group",
      max_duration_mins: 60,
    })
    expect(reply.actionId).toBeDefined()
    const action = actionOf(setup, reply.actionId)
    expect(action.preview.title).toBe("Create a LettuceMeet poll?")
    expect(fieldsOf(action)).toMatchObject({
      Title: "New poll",
      Type: "group",
      Dates: "2026-01-13",
      Time: "10:00–12:00",
      "Duration limit": "60 minutes",
      "Time zone": "Asia/Tokyo",
    })
    expect(action.preview.body).toBe("Hello")
    expect(JSON.stringify(action.snapshot)).not.toContain(setup.fake.token)
    const done = await decide(setup, reply.actionId ?? "")
    expect(done.status.state).toBe("succeeded")
    const created = [...setup.fake.polls.values()][0]
    expect(created).toMatchObject({
      title: "New poll",
      description: "Hello",
      pollStartTime: "10:00:00Z",
      pollEndTime: "12:00:00Z",
      maxScheduledDurationMins: 60,
      timeZone: "Asia/Tokyo",
      pollDates: ["2026-01-13"],
      ownerId: "user-owner",
    })
  })

  it("refuses to create a poll without a time zone", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    await expect(
      run(setup, "create_poll", {
        title: "No zone",
        dates: ["2026-01-13"],
      }),
    ).rejects.toThrow(/A time zone is needed/u)
  })

  it("changes poll fields after approval and stops when the poll changes while it waits", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({ title: "Team sync" })
    const reply = await run(setup, "update_poll", {
      poll: poll.id,
      title: "New title",
      dates: ["2026-01-12", "2026-01-13"],
      start_time: "10:00",
    })
    const action = actionOf(setup, reply.actionId)
    expect(action.preview.title).toBe("Change this LettuceMeet poll?")
    expect(fieldsOf(action)).toMatchObject({
      Title: "Team sync → New title",
      Dates: "2026-01-12 → 2026-01-12, 2026-01-13",
      Time: "09:00–17:00 → 10:00–17:00",
      Answers: "0",
    })
    const done = await decide(setup, reply.actionId ?? "")
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.polls.get(poll.id)).toMatchObject({
      title: "New title",
      pollDates: ["2026-01-12", "2026-01-13"],
      pollStartTime: "10:00:00Z",
      pollEndTime: "17:00:00.000Z",
    })
    const waiting = await run(setup, "update_poll", {
      poll: poll.id,
      title: "Too late",
    })
    setup.fake.addResponse(poll.id, {
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    const refused = await decide(setup, waiting.actionId ?? "")
    expect(refused.status.state).toBe("failed")
    expect(failureOf(refused)).toContain("changed since it was shown")
    expect(setup.fake.polls.get(poll.id)?.title).toBe("New title")
  })

  it("changes the poll time zone when the argument asks for it", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({ title: "Team sync" })
    const reply = await run(setup, "update_poll", {
      poll: poll.id,
      timeZone: "Europe/London",
    })
    const action = actionOf(setup, reply.actionId)
    expect(fieldsOf(action)).toMatchObject({
      "Time zone": "Asia/Tokyo → Europe/London",
    })
    const done = await decide(setup, reply.actionId ?? "")
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.polls.get(poll.id)?.timeZone).toBe("Europe/London")
  })

  it("refuses a poll owned by someone else and a change with no fields", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const theirs = setup.fake.addPoll({
      title: "Theirs",
      ownerId: setup.fake.other.id,
    })
    await expect(run(setup, "update_poll", { poll: theirs.id, title: "X" })).rejects.toThrow(
      /Only the poll's owner/u,
    )
    const mine = setup.fake.addPoll({ title: "Mine" })
    await expect(run(setup, "update_poll", { poll: mine.id, title: "Mine" })).rejects.toThrow(
      /nothing to change/u,
    )
  })

  it("deletes a poll after approval", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({ title: "Delete me" })
    const reply = await run(setup, "delete_poll", { poll: poll.id })
    const action = actionOf(setup, reply.actionId)
    expect(action.preview.title).toBe("Delete this LettuceMeet poll?")
    expect(fieldsOf(action)).toMatchObject({
      Poll: "Delete me",
      Answers: "0",
      Scheduled: "no",
      Link: "https://lettucemeet.com/l/poll-1",
    })
    expect(action.preview.body).toContain("cannot be undone")
    const done = await decide(setup, reply.actionId ?? "")
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.polls.get(poll.id)).toBeUndefined()
  })

  it("schedules and clears the time after approval", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({
      title: "Team sync",
      timeZone: "Asia/Tokyo",
      pollDates: ["2026-01-12"],
    })
    const reply = await run(setup, "schedule_poll", {
      poll: poll.id,
      date: "2026-01-12",
      start_time: "10:00",
      end_time: "11:00",
    })
    const action = actionOf(setup, reply.actionId)
    expect(action.preview.title).toBe("Schedule this LettuceMeet poll?")
    expect(fieldsOf(action)).toMatchObject({
      Now: "not scheduled",
      New: "2026-01-12 10:00–11:00",
      "Time zone": "Asia/Tokyo",
    })
    const done = await decide(setup, reply.actionId ?? "")
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.polls.get(poll.id)).toMatchObject({
      start: "2026-01-12T01:00:00.000Z",
      end: "2026-01-12T02:00:00.000Z",
      isScheduled: true,
    })
    const clearReply = await run(setup, "schedule_poll", {
      poll: poll.id,
      clear: true,
    })
    const clearAction = actionOf(setup, clearReply.actionId)
    expect(clearAction.preview.title).toBe("Clear the scheduled time?")
    expect(fieldsOf(clearAction)).toMatchObject({
      Now: "2026-01-12 10:00–11:00",
    })
    const cleared = await decide(setup, clearReply.actionId ?? "")
    expect(cleared.status.state).toBe("succeeded")
    expect(setup.fake.polls.get(poll.id)).toMatchObject({
      start: null,
      end: null,
      isScheduled: false,
    })
  })
})

describe("LettuceMeet answers", () => {
  it("responds as the connected account after approval", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({
      title: "Team sync",
      ownerId: setup.fake.other.id,
      pollDates: ["2026-01-12"],
    })
    const reply = await run(setup, "respond", {
      poll: poll.id,
      slots: [{ date: "2026-01-12", start_time: "09:00", end_time: "10:00" }],
    })
    const action = actionOf(setup, reply.actionId)
    expect(action.preview.title).toBe("Answer this LettuceMeet poll?")
    expect(fieldsOf(action)).toMatchObject({
      As: "Alice",
      "Other answers": "0",
      "Time zone": "Asia/Tokyo",
    })
    expect(action.preview.body).toBe("2026-01-12 09:00–10:00")
    const done = await decide(setup, reply.actionId ?? "")
    expect(done.status.state).toBe("succeeded")
    const saved = setup.fake.polls.get(poll.id)
    expect(saved?.responses[0]).toMatchObject({
      user: { __typename: "User", id: "user-owner", name: "Alice" },
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    await expect(
      run(setup, "respond", {
        poll: poll.id,
        slots: [{ date: "2026-01-12", start_time: "10:00", end_time: "11:00" }],
      }),
    ).rejects.toThrow(/already answered/u)
  })

  it("changes and deletes only this account's answer after approval", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({
      title: "Team sync",
      ownerId: setup.fake.other.id,
    })
    const own = setup.fake.addResponse(poll.id, {
      user: { __typename: "User", id: "user-owner", name: "Alice" },
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    const reply = await run(setup, "update_response", {
      response_id: own.id,
      slots: [{ date: "2026-01-12", start_time: "10:00", end_time: "12:00" }],
    })
    const action = actionOf(setup, reply.actionId)
    expect(action.preview.title).toBe("Change your answer?")
    expect(fieldsOf(action)).toMatchObject({
      As: "Alice",
      Current: "1 time ranges",
      New: "1 time ranges",
      "Time zone": "Asia/Tokyo",
    })
    const done = await decide(setup, reply.actionId ?? "")
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.polls.get(poll.id)?.responses[0]?.availabilities).toEqual([
      { start: "2026-01-12T01:00:00.000Z", end: "2026-01-12T03:00:00.000Z" },
    ])
    const waiting = await run(setup, "update_response", {
      response_id: own.id,
      slots: [{ date: "2026-01-12", start_time: "09:00", end_time: "10:00" }],
    })
    setup.fake.changeResponse(poll.id, own.id, [
      { start: "2026-01-12T04:00:00.000Z", end: "2026-01-12T05:00:00.000Z" },
    ])
    const refused = await decide(setup, waiting.actionId ?? "")
    expect(refused.status.state).toBe("failed")
    expect(failureOf(refused)).toContain("answer changed")
    const deletion = await run(setup, "delete_response", { response_id: own.id })
    const deleteAction = actionOf(setup, deletion.actionId)
    expect(deleteAction.preview.title).toBe("Delete your answer?")
    expect(fieldsOf(deleteAction)).toMatchObject({
      As: "Alice",
      Times: "1 time ranges",
    })
    const deleted = await decide(setup, deletion.actionId ?? "")
    expect(deleted.status.state).toBe("succeeded")
    expect(setup.fake.polls.get(poll.id)?.responses).toEqual([])
  })

  it("never changes or deletes an anonymous answer", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({
      title: "Team sync",
      ownerId: setup.fake.other.id,
    })
    const anonymous = setup.fake.addResponse(poll.id, {
      user: { __typename: "AnonymousUser", name: "Guest" },
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    await expect(
      run(setup, "update_response", {
        response_id: anonymous.id,
        slots: [{ date: "2026-01-12", start_time: "10:00", end_time: "11:00" }],
      }),
    ).rejects.toThrow(/only answers made by the connected account/u)
    await expect(run(setup, "delete_response", { response_id: anonymous.id })).rejects.toThrow(
      /only answers made by the connected account/u,
    )
    expect(setup.fake.polls.get(poll.id)?.responses).toHaveLength(1)
  })
})

describe("approval helpers", () => {
  it("keeps the approved snapshot free of the session token", async () => {
    const setup = await lettucemeetSetup()
    await setup.ready()
    const poll = setup.fake.addPoll({ title: "Team sync" })
    const action = await approve(setup, "delete_poll", { poll: poll.id })
    expect(action.status.state).toBe("succeeded")
    expect(JSON.stringify(action.snapshot)).not.toContain(setup.fake.token)
  })
})
