import { describe, expect, it } from "vitest"
import type { ConnectorEvent, EventRecord } from "../src/contract"
import {
  EVENT_RETENTION_COUNT,
  EVENT_RETENTION_MS,
  eventPollProblem,
  readEventRecords,
  trimEventRecords,
} from "../src/shared/events"

const event = (key: string): ConnectorEvent => ({
  key,
  kind: "feed.item",
  occurredAt: 100,
  summary: key,
  ref: null,
})

const record = (seq: number, receivedAt = 1_000): EventRecord => ({
  seq,
  stream: { entryId: "e1", connectionId: "c1" },
  connector: "feed",
  event: event(`k${seq}`),
  receivedAt,
})

const every = () => true

describe("event poll validation", () => {
  it("accepts a valid poll result", () => {
    expect(
      eventPollProblem({
        events: [event("k1"), { ...event("k2"), own: true }],
        cursor: { token: "next" },
        gap: "the history was reset",
      }),
    ).toBeUndefined()
  })

  it("refuses results that are not a poll", () => {
    expect(eventPollProblem(null)).toBe("the poll returned no result")
    expect(eventPollProblem({ events: [], cursor: undefined })).toBe(
      "the poll's cursor is not JSON",
    )
    expect(eventPollProblem({ events: "no", cursor: 1 })).toBe("the poll's events are not a list")
    expect(eventPollProblem({ events: [], cursor: 1, gap: 2 })).toBe("the poll's gap is not text")
  })

  it("refuses events that are not connector events", () => {
    const valid = event("k1")
    expect(eventPollProblem({ events: [valid], cursor: 1 })).toBeUndefined()
    const cases: unknown[] = [
      { ...valid, key: "" },
      { ...valid, kind: "" },
      { ...valid, summary: null },
      { ...valid, occurredAt: -1 },
      { ...valid, occurredAt: 1.5 },
      { ...valid, ref: undefined },
      { ...valid, own: "yes" },
    ]
    for (const broken of cases) {
      expect(eventPollProblem({ events: [broken], cursor: 1 })).toBe(
        "the poll returned an event that is not one",
      )
    }
  })
})

describe("event retention", () => {
  it("keeps the newest records up to the count limit", () => {
    const records = Array.from({ length: EVENT_RETENTION_COUNT + 2 }, (_, index) =>
      record(index + 1),
    )
    const result = trimEventRecords(records, 1_000)
    expect(result.kept).toHaveLength(EVENT_RETENTION_COUNT)
    expect(result.kept[0]?.seq).toBe(3)
    expect(result.kept.at(-1)?.seq).toBe(EVENT_RETENTION_COUNT + 2)
    expect(result.dropped.map((item) => item.seq)).toEqual([1, 2])
  })

  it("drops records older than the age limit", () => {
    const records = [record(1, 500), record(2, 1_000), record(3, 1_001)]
    const result = trimEventRecords(records, 1_000 + EVENT_RETENTION_MS)
    expect(result.kept.map((item) => item.seq)).toEqual([2, 3])
    expect(result.dropped.map((item) => item.seq)).toEqual([1])
  })
})

describe("event reads", () => {
  it("returns records after the cursor in order, up to the limit", () => {
    const records = [record(3), record(1), record(2)]
    const read = readEventRecords(records, 0, 2, undefined, every)
    expect(read.records.map((item) => item.seq)).toEqual([1, 2])
    expect(read.next).toBe(2)
    expect(read.gap).toBe(false)
    const next = readEventRecords(records, read.next, 2, undefined, every)
    expect(next.records.map((item) => item.seq)).toEqual([3])
    expect(next.next).toBe(3)
  })

  it("keeps the cursor when there is nothing new", () => {
    const read = readEventRecords([record(1)], 1, 10, undefined, every)
    expect(read.records).toEqual([])
    expect(read.next).toBe(1)
    expect(read.gap).toBe(false)
  })

  it("fills the limit with records in scope and moves past the ones out of scope", () => {
    const records = [1, 2, 3, 4, 5].map((seq) => record(seq))
    const odd = (item: ConnectorEvent) => ["k1", "k3"].includes(item.key)
    const first = readEventRecords(records, 0, 1, undefined, odd)
    expect(first.records.map((item) => item.seq)).toEqual([1])
    expect(first.next).toBe(1)
    const second = readEventRecords(records, first.next, 2, undefined, odd)
    expect(second.records.map((item) => item.seq)).toEqual([3])
    expect(second.next).toBe(5)
  })

  it("reports a gap when records after the cursor were dropped", () => {
    const read = readEventRecords([record(4), record(5)], 1, 10, 3, every)
    expect(read.records.map((item) => item.seq)).toEqual([4, 5])
    expect(read.gap).toBe(true)
    expect(read.next).toBe(5)
    const after = readEventRecords([record(4), record(5)], 3, 10, 3, every)
    expect(after.gap).toBe(false)
  })

  it("advances over a gap with no records left", () => {
    const read = readEventRecords([], 0, 10, 4, every)
    expect(read.records).toEqual([])
    expect(read.gap).toBe(true)
    expect(read.next).toBe(4)
  })
})
