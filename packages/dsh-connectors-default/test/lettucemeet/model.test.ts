import { describe, expect, it } from "vitest"
import { bestSlots } from "../../src/lettucemeet/host/model/best"
import { dateListText, pollChanges } from "../../src/lettucemeet/host/model/changes"
import {
  CURSOR_RESET_MESSAGE,
  eventsFrom,
  POLL_SCHEDULED,
  RESPONSE_ADDED,
  RESPONSE_CHANGED,
  RESPONSE_REMOVED,
  readEventCursor,
  responseState,
  type WatchPoll,
} from "../../src/lettucemeet/host/model/events"
import { pollTypeName, pollWindows } from "../../src/lettucemeet/host/model/poll"
import { pollRefOf, pollUrl } from "../../src/lettucemeet/host/model/ref"
import { intervalsOfSlots } from "../../src/lettucemeet/host/model/slots"
import {
  formatLocal,
  instantOfLocal,
  isDateString,
  isTimeZone,
  parsePollTime,
} from "../../src/lettucemeet/host/model/time"
import { resolveTimeZone } from "../../src/lettucemeet/host/model/timezone"
import { json } from "../../src/mail/library"

const POLL = {
  id: "poll-1",
  title: "Team sync",
  pollStartTime: "09:00:00.000Z",
  pollEndTime: "17:00:00.000Z",
  timeZone: "Asia/Tokyo",
  pollDates: ["2026-01-12"],
}

function response(
  id: string,
  name: string,
  availabilities: readonly { readonly start: string; readonly end: string }[],
  anonymous = false,
) {
  return {
    id,
    user: anonymous
      ? { __typename: "AnonymousUser" as const, name }
      : { __typename: "User" as const, id: `user-${id}`, name },
    availabilities,
  }
}

function watchPoll(
  id: string,
  responses: WatchPoll["pollResponses"],
  extra: Partial<WatchPoll> = {},
): WatchPoll {
  return {
    id,
    title: "Team sync",
    updatedAt: "2026-01-01T00:00:00.000Z",
    timeZone: "Asia/Tokyo",
    start: null,
    end: null,
    isScheduled: false,
    pollResponses: responses,
    ...extra,
  }
}

describe("poll references", () => {
  it("reads a URL and an id", () => {
    expect(pollRefOf("https://lettucemeet.com/l/abc12")).toEqual({
      id: "abc12",
      url: "https://lettucemeet.com/l/abc12",
    })
    expect(pollRefOf("https://www.lettucemeet.com/l/abc12/edit")).toEqual({
      id: "abc12",
      url: "https://lettucemeet.com/l/abc12",
    })
    expect(pollRefOf("lettucemeet.com/l/abc12")).toEqual({
      id: "abc12",
      url: "https://lettucemeet.com/l/abc12",
    })
    expect(pollRefOf("abc12").id).toBe("abc12")
    expect(pollUrl("abc12")).toBe("https://lettucemeet.com/l/abc12")
  })

  it("refuses another host and a broken reference", () => {
    expect(() => pollRefOf("https://example.com/l/abc12")).toThrow(/lettucemeet\.com/u)
    expect(() => pollRefOf("https://lettucemeet.com/about")).toThrow(/must look like/u)
    expect(() => pollRefOf("")).toThrow(/empty/u)
    expect(() => pollRefOf("two words")).toThrow(/id is not valid/u)
  })
})

describe("time zones", () => {
  it("converts local times in an IANA zone", () => {
    const instant = instantOfLocal("2026-01-12", "09:00", "Asia/Tokyo")
    expect(new Date(instant).toISOString()).toBe("2026-01-12T00:00:00.000Z")
    expect(formatLocal(instant, "Asia/Tokyo")).toBe("2026-01-12 09:00")
    expect(isTimeZone("Asia/Tokyo")).toBe(true)
    expect(isTimeZone("Not/AZone")).toBe(false)
    expect(isDateString("2026-02-30")).toBe(false)
    expect(isDateString("2026-01-12")).toBe(true)
  })

  it("moves a missing local time forward and picks the earlier repeated time", () => {
    const spring = instantOfLocal("2024-03-10", "02:30", "America/New_York")
    expect(formatLocal(spring, "America/New_York")).toBe("2024-03-10 03:30")
    const fall = instantOfLocal("2024-11-03", "01:30", "America/New_York")
    expect(new Date(fall).toISOString()).toBe("2024-11-03T05:30:00.000Z")
  })

  it("uses the poll's zone, then the argument, then the setting", () => {
    expect(
      resolveTimeZone({
        argument: "Europe/London",
        poll: "Asia/Tokyo",
        setting: "America/New_York",
      }),
    ).toBe("Europe/London")
    expect(resolveTimeZone({ poll: "Asia/Tokyo", setting: "America/New_York" })).toBe("Asia/Tokyo")
    expect(resolveTimeZone({ setting: "Asia/Tokyo" })).toBe("Asia/Tokyo")
    expect(() => resolveTimeZone({})).toThrow(/A time zone is needed/u)
    expect(() => resolveTimeZone({ argument: "Bad/Zone" })).toThrow(/is not known/u)
  })
})

describe("poll windows and slots", () => {
  it("turns poll dates and hours into UTC windows", () => {
    const windows = pollWindows(POLL, "Asia/Tokyo")
    expect(windows).toHaveLength(1)
    expect(new Date(windows[0]?.start ?? 0).toISOString()).toBe("2026-01-12T00:00:00.000Z")
    expect(new Date(windows[0]?.end ?? 0).toISOString()).toBe("2026-01-12T08:00:00.000Z")
    expect(parsePollTime("08:00:00.000Z")).toEqual({ hour: 8, minute: 0 })
    expect(pollTypeName(0)).toBe("group")
    expect(pollTypeName(1)).toBe("one-on-one")
  })

  it("merges adjacent slots and refuses slots outside the poll", () => {
    const merged = intervalsOfSlots(
      [
        { date: "2026-01-12", start_time: "09:00", end_time: "10:00" },
        { date: "2026-01-12", start_time: "10:00", end_time: "11:00" },
      ],
      "Asia/Tokyo",
      POLL,
    )
    expect(merged).toEqual([
      {
        start: Date.parse("2026-01-12T00:00:00.000Z"),
        end: Date.parse("2026-01-12T02:00:00.000Z"),
      },
    ])
    expect(() =>
      intervalsOfSlots(
        [{ date: "2026-01-12", start_time: "08:00", end_time: "09:00" }],
        "Asia/Tokyo",
        POLL,
      ),
    ).toThrow(/outside/u)
    expect(() =>
      intervalsOfSlots(
        [{ date: "2026-01-12", start_time: "09:15", end_time: "10:00" }],
        "Asia/Tokyo",
        POLL,
      ),
    ).toThrow(/steps of 30/u)
    expect(() =>
      intervalsOfSlots(
        [{ date: "2026-01-12", start_time: "10:00", end_time: "09:00" }],
        "Asia/Tokyo",
        POLL,
      ),
    ).toThrow(/end after/u)
  })
})

describe("best time ranges", () => {
  it("groups consecutive starts with the same set and ranks by count", () => {
    const window = { ...POLL, pollStartTime: "09:00:00.000Z", pollEndTime: "12:00:00.000Z" }
    const best = bestSlots({
      poll: window,
      durationMins: 30,
      timeZone: "Asia/Tokyo",
      responses: [
        {
          id: "a",
          name: "Alice",
          intervals: [
            {
              start: Date.parse("2026-01-12T00:00:00.000Z"),
              end: Date.parse("2026-01-12T03:00:00.000Z"),
            },
          ],
        },
        {
          id: "b",
          name: "Bob",
          intervals: [
            {
              start: Date.parse("2026-01-12T00:00:00.000Z"),
              end: Date.parse("2026-01-12T01:30:00.000Z"),
            },
          ],
        },
        {
          id: "c",
          name: "Carol",
          intervals: [
            {
              start: Date.parse("2026-01-12T01:30:00.000Z"),
              end: Date.parse("2026-01-12T03:00:00.000Z"),
            },
          ],
        },
      ],
    })
    expect(best).toEqual([
      {
        start: Date.parse("2026-01-12T00:00:00.000Z"),
        end: Date.parse("2026-01-12T01:30:00.000Z"),
        count: 2,
        responseIds: ["a", "b"],
        names: ["Alice", "Bob"],
      },
      {
        start: Date.parse("2026-01-12T01:30:00.000Z"),
        end: Date.parse("2026-01-12T03:00:00.000Z"),
        count: 2,
        responseIds: ["a", "c"],
        names: ["Alice", "Carol"],
      },
    ])
  })

  it("returns nothing without responses or a fitting range", () => {
    expect(
      bestSlots({
        poll: POLL,
        durationMins: 30,
        timeZone: "Asia/Tokyo",
        responses: [],
      }),
    ).toEqual([])
    expect(
      bestSlots({
        poll: POLL,
        durationMins: 1440,
        timeZone: "Asia/Tokyo",
        responses: [],
      }),
    ).toEqual([])
  })
})

describe("poll changes", () => {
  const facts = {
    title: "Team sync",
    description: null,
    pollStartTime: "09:00",
    pollEndTime: "17:00",
    pollDates: ["2026-01-12"],
    maxScheduledDurationMins: 0,
    timeZone: "Asia/Tokyo",
  }

  it("shows changed fields and hides unchanged ones", () => {
    expect(
      pollChanges(facts, {
        title: "New title",
        dates: ["2026-01-12", "2026-01-13"],
        startTime: "10:00",
        maxDurationMins: 60,
        timeZone: "Europe/London",
        description: "New text",
      }),
    ).toEqual([
      { label: "Title", now: "Team sync", next: "New title" },
      {
        label: "Description",
        now: "none",
        next: "replaced; the new text is below the fields",
      },
      {
        label: "Dates",
        now: "2026-01-12",
        next: "2026-01-12, 2026-01-13",
      },
      { label: "Time", now: "09:00–17:00", next: "10:00–17:00" },
      { label: "Duration limit", now: "none", next: "60 minutes" },
      { label: "Time zone", now: "Asia/Tokyo", next: "Europe/London" },
    ])
    expect(pollChanges(facts, {})).toEqual([])
    expect(dateListText(["2026-01-12", "2026-01-13", "2026-01-14", "2026-01-15"])).toBe(
      "2026-01-12 – 2026-01-15 (4 dates)",
    )
  })
})

describe("response events", () => {
  it("builds a baseline without events, then reports added, changed and removed answers", () => {
    const first = response("r1", "Bob", [
      { start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" },
    ])
    const baseline = eventsFrom({
      cursor: undefined,
      polls: [watchPoll("poll-1", [first])],
      me: "user-owner",
    })
    expect(baseline.events).toEqual([])
    expect(baseline.cursor.v).toBe(1)
    expect(baseline.cursor.polls["poll-1"]?.responses.r1?.n).toBe(1)
    const read = readEventCursor(json(baseline.cursor))
    expect(read.ok).toBe(true)
    if (!read.ok) return
    const added = response("r2", "Carol", [
      { start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T02:00:00.000Z" },
    ])
    const next = eventsFrom({
      cursor: read.value,
      polls: [watchPoll("poll-1", [first, added])],
      me: "user-owner",
    })
    expect(next.events).toHaveLength(1)
    expect(next.events[0]).toMatchObject({
      kind: RESPONSE_ADDED,
      ref: {
        poll_id: "poll-1",
        poll_url: "https://lettucemeet.com/l/poll-1",
        response_id: "r2",
      },
    })
    expect(next.events[0]?.own).toBeUndefined()
    expect(next.cursor.polls["poll-1"]?.rev).toBe(1)
    const changed = response("r1", "Bob", [
      { start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T05:00:00.000Z" },
    ])
    const changedResult = eventsFrom({
      cursor: next.cursor,
      polls: [watchPoll("poll-1", [changed, added])],
      me: "user-owner",
    })
    expect(changedResult.events.map((event) => event.kind)).toEqual([RESPONSE_CHANGED])
    expect(changedResult.events[0]?.summary).toContain("1 → 1")
    const removed = eventsFrom({
      cursor: changedResult.cursor,
      polls: [watchPoll("poll-1", [changed])],
      me: "user-owner",
    })
    expect(removed.events.map((event) => event.kind)).toEqual([RESPONSE_REMOVED])
    expect(removed.events[0]?.ref).toMatchObject({ response_id: "r2" })
  })

  it("marks this account's answer as own and anonymous answers as not own", () => {
    const mine = response("r1", "Alice", [
      { start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" },
    ])
    mine.user = { __typename: "User", id: "user-owner", name: "Alice" }
    const anonymous = response(
      "r2",
      "Guest",
      [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
      true,
    )
    const baseline = eventsFrom({
      cursor: undefined,
      polls: [watchPoll("poll-1", [])],
      me: "user-owner",
    })
    const result = eventsFrom({
      cursor: baseline.cursor,
      polls: [watchPoll("poll-1", [mine, anonymous])],
      me: "user-owner",
    })
    expect(result.events.map((event) => event.own)).toEqual([true, undefined])
    expect(responseState(mine, "user-owner").own).toBe(true)
    expect(responseState(anonymous, "user-owner").own).toBe(false)
  })

  it("reports a scheduled time that is set, changed and cleared", () => {
    const baseline = eventsFrom({
      cursor: undefined,
      polls: [watchPoll("poll-1", [])],
      me: "user-owner",
    })
    const set = eventsFrom({
      cursor: baseline.cursor,
      polls: [
        watchPoll("poll-1", [], {
          start: "2026-01-12T01:00:00.000Z",
          end: "2026-01-12T02:00:00.000Z",
          isScheduled: true,
        }),
      ],
      me: "user-owner",
    })
    expect(set.events).toHaveLength(1)
    expect(set.events[0]).toMatchObject({ kind: POLL_SCHEDULED })
    expect(set.events[0]?.own).toBeUndefined()
    expect(set.events[0]?.summary).toContain("10:00–11:00")
    const cleared = eventsFrom({
      cursor: set.cursor,
      polls: [watchPoll("poll-1", [], { isScheduled: false })],
      me: "user-owner",
    })
    expect(cleared.events).toHaveLength(1)
    expect(cleared.events[0]?.kind).toBe(POLL_SCHEDULED)
    expect(cleared.events[0]?.summary).toContain("cleared")
  })

  it("refuses a cursor from another shape and does not report vanished polls", () => {
    expect(readEventCursor(json({ v: 2 })).ok).toBe(false)
    const baseline = eventsFrom({
      cursor: undefined,
      polls: [watchPoll("poll-1", [])],
      me: "user-owner",
    })
    const gone = eventsFrom({ cursor: baseline.cursor, polls: [], me: "user-owner" })
    expect(gone.events).toEqual([])
    expect(gone.cursor.polls).toEqual({})
    expect(CURSOR_RESET_MESSAGE).toContain("cursor")
  })
})
