import { describe, expect, it } from "vitest"
import type { EventRecord, Inquiry } from "../src/contract"
import {
  type EventStreamRecord,
  eventRecordSchema,
  eventStreamRecordSchema,
} from "../src/host/events/domain"
import { CONNECTOR_FEED_DOMAIN } from "../src/host/feed/domain"
import { inquiryRecordSchema } from "../src/host/inquiries/domain"
import { memoryFacility } from "./support/storage-facility"

const stream = (): EventStreamRecord => ({
  entryId: "e1",
  connectionId: "c1",
  connector: "feed",
  cursor: { token: "next" },
  gap: "the history expired",
  lastSeq: 2,
  droppedThrough: 1,
  updatedAt: 10,
})

const record = (): EventRecord => ({
  seq: 1,
  stream: { entryId: "e1", connectionId: "c1" },
  connector: "feed",
  event: {
    key: "m1",
    kind: "feed.item",
    occurredAt: 10,
    summary: "Item",
    ref: { id: 1 },
    own: true,
  },
  receivedAt: 10,
})

const inquiry = (): Inquiry => ({
  id: "inq-1",
  owner: "owner",
  key: "thread:1",
  title: { en: "Allow?" },
  body: "Choose.",
  choices: [{ id: "yes", label: { en: "Yes" }, tone: "allow" }],
  context: { entryId: "e1" },
  data: null,
  createdAt: 10,
  updatedAt: 10,
  expiresAt: 70,
  status: { state: "open" },
})

describe("the connector feed storage domain", () => {
  it("is dsh_connector_feed version 1 with streams, records and inquiries", () => {
    expect(CONNECTOR_FEED_DOMAIN.name).toBe("dsh_connector_feed")
    expect(CONNECTOR_FEED_DOMAIN.version).toBe(1)
    expect(Object.keys(CONNECTOR_FEED_DOMAIN.tables).sort()).toEqual([
      "inquiries",
      "records",
      "streams",
    ])
  })

  it("checks its records with zod", () => {
    expect(eventStreamRecordSchema.safeParse(stream()).success).toBe(true)
    expect(eventStreamRecordSchema.safeParse({ ...stream(), lastSeq: -1 }).success).toBe(false)
    expect(eventStreamRecordSchema.safeParse({ ...stream(), gap: 1 }).success).toBe(false)
    expect(eventRecordSchema.safeParse(record()).success).toBe(true)
    expect(eventRecordSchema.safeParse({ ...record(), seq: 0 }).success).toBe(false)
    expect(
      eventRecordSchema.safeParse({ ...record(), event: { ...record().event, occurredAt: 1.5 } })
        .success,
    ).toBe(false)
    expect(inquiryRecordSchema.safeParse(inquiry()).success).toBe(true)
    expect(inquiryRecordSchema.safeParse({ ...inquiry(), id: "Bad" }).success).toBe(false)
    expect(
      inquiryRecordSchema.safeParse({
        ...inquiry(),
        status: { state: "answered", answer: { choice: "", at: 10, origin: { surface: "web" } } },
      }).success,
    ).toBe(false)
  })

  it("rejects an invalid stored record when it opens", async () => {
    const facility = memoryFacility()
    facility.records("dsh_connector_feed", "inquiries").broken = { id: "broken" }
    await expect(facility.open(CONNECTOR_FEED_DOMAIN as never)).rejects.toThrow()
  })
})
