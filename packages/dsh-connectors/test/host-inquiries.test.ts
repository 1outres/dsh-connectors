import { describe, expect, it } from "vitest"
import type {
  Inquiry,
  InquiryAnswer,
  InquiryChoice,
  InquiryOwner,
  InquiryRequest,
} from "../src/contract"
import { CONNECTOR_FEED_DOMAIN } from "../src/host/feed/domain"
import {
  INQUIRY_MAX_TTL_MS,
  INQUIRY_MIN_TTL_MS,
  INQUIRY_RETENTION_MS,
} from "../src/shared/inquiries"
import { type FakeClock, fakeClock } from "./support/clock"
import { hubFixture } from "./support/hub"
import { memoryFacility } from "./support/storage-facility"

const choice = (id: string, tone: InquiryChoice["tone"] = "neutral"): InquiryChoice => ({
  id,
  label: { en: id },
  tone,
})

const choices = [choice("yes", "allow"), choice("no", "deny")]

const request = (
  over: Partial<Omit<InquiryRequest, "owner">> = {},
): Omit<InquiryRequest, "owner"> => ({
  key: "thread:1",
  title: { en: "Allow this sender?" },
  body: "Choose one.",
  choices,
  ttlMs: INQUIRY_MIN_TTL_MS,
  context: { entryId: "e1", connectionId: "c1" },
  data: { thread: "1" },
  ...over,
})

interface Storage {
  readonly facility: ReturnType<typeof memoryFacility>
  readonly domain: {
    table(name: "streams" | "records" | "inquiries"): unknown
    close(): Promise<void>
  }
  readonly feed: {
    streams: never
    records: never
    inquiries: never
  }
}

async function feedStorage(): Promise<Storage> {
  const facility = memoryFacility()
  const domain = await facility.open<Storage["domain"]>(CONNECTOR_FEED_DOMAIN as never)
  return {
    facility,
    domain,
    feed: {
      streams: domain.table("streams") as never,
      records: domain.table("records") as never,
      inquiries: domain.table("inquiries") as never,
    },
  }
}

interface InquiryOptions {
  readonly clock?: FakeClock
  readonly storage?: Storage
  readonly sharedStorage?: boolean
  readonly newInquiryId?: () => string
  readonly warn?: (message: string) => void
  readonly answered?: (inquiry: Inquiry, answer: InquiryAnswer) => Promise<void>
  readonly expired?: (inquiry: Inquiry) => Promise<void>
}

async function inquirySetup(options: InquiryOptions = {}) {
  const clock = options.clock ?? fakeClock()
  const storage = options.storage ?? (await feedStorage())
  let counter = 0
  const fixture = hubFixture({
    now: clock.now,
    later: clock.later,
    feed: storage.feed,
    newInquiryId: options.newInquiryId ?? (() => `inq-${++counter}`),
    ...(options.warn === undefined ? {} : { warn: options.warn }),
  })
  const answered: { readonly inquiry: Inquiry; readonly answer: InquiryAnswer }[] = []
  const expired: Inquiry[] = []
  const owner: InquiryOwner = {
    id: "owner",
    async answered(inquiry, answer) {
      answered.push({ inquiry, answer })
      await options.answered?.(inquiry, answer)
    },
    async expired(inquiry) {
      expired.push(inquiry)
      await options.expired?.(inquiry)
    },
  }
  const handle = fixture.hub.inquiries.registerOwner(owner)
  return {
    fixture,
    hub: fixture.hub,
    clock,
    storage,
    handle,
    owner,
    answered,
    expired,
    request,
    async close() {
      await fixture.close()
      if (options.sharedStorage !== true) await storage.domain.close()
    },
  }
}

describe("inquiry owners", () => {
  it("registers one handle per owner id and refuses a duplicate", async () => {
    const s = await inquirySetup()
    expect(() =>
      s.hub.inquiries.registerOwner({
        id: "owner",
        answered: async () => {},
      }),
    ).toThrow("already registered")
    s.handle.dispose()
    const replacement = s.hub.inquiries.registerOwner({
      id: "owner",
      answered: async () => {},
    })
    replacement.dispose()
    await s.close()
  })

  it("refuses to open after its handle is disposed", async () => {
    const s = await inquirySetup()
    s.handle.dispose()
    await expect(s.handle.open(s.request())).rejects.toThrow("not registered")
    await s.close()
  })
})

describe("inquiries", () => {
  it("opens an inquiry, stores it in the feed domain and lists open inquiries", async () => {
    const s = await inquirySetup()
    expect(s.hub.inquiries.open()).toEqual([])
    const inquiry = await s.handle.open(s.request())
    expect(inquiry).toEqual({
      id: "inq-1",
      owner: "owner",
      key: "thread:1",
      title: { en: "Allow this sender?" },
      body: "Choose one.",
      choices,
      context: { entryId: "e1", connectionId: "c1" },
      data: { thread: "1" },
      createdAt: 10_000,
      updatedAt: 10_000,
      expiresAt: 10_000 + INQUIRY_MIN_TTL_MS,
      status: { state: "open" },
    })
    expect(s.handle.list()).toEqual([inquiry])
    expect(s.hub.inquiries.open()).toEqual([inquiry])
    expect(s.hub.inquiries.get(inquiry.id)).toEqual(inquiry)
    expect(s.storage.facility.records("dsh_connector_feed", "inquiries")).toEqual({
      "inq-1": inquiry,
    })
    const second = await s.handle.open(s.request({ key: "thread:2" }))
    expect(s.handle.list().map((item) => item.key)).toEqual(["thread:1", "thread:2"])
    expect(second.id).toBe("inq-2")
    await s.close()
  })

  it("checks the ttl, request fields and generated inquiry id", async () => {
    const s = await inquirySetup()
    await expect(s.handle.open(s.request({ ttlMs: INQUIRY_MIN_TTL_MS - 1 }))).rejects.toThrow(
      `ttlMs must be between ${INQUIRY_MIN_TTL_MS} and ${INQUIRY_MAX_TTL_MS} ms`,
    )
    await expect(s.handle.open(s.request({ ttlMs: INQUIRY_MAX_TTL_MS + 1 }))).rejects.toThrow(
      `ttlMs must be between ${INQUIRY_MIN_TTL_MS} and ${INQUIRY_MAX_TTL_MS} ms`,
    )
    await expect(s.handle.open(s.request({ ttlMs: 60_000.5 }))).rejects.toThrow(
      "ttlMs must be an integer",
    )
    await expect(s.handle.open(s.request({ key: "" }))).rejects.toThrow("the inquiry key is empty")
    await expect(s.handle.open(s.request({ data: undefined as never }))).rejects.toThrow(
      "the inquiry data is not JSON",
    )
    expect(s.handle.list()).toEqual([])
    await s.close()
    const badId = await inquirySetup({ newInquiryId: () => "Bad Id" })
    await expect(badId.handle.open(badId.request())).rejects.toThrow("is not a valid inquiry id")
    await badId.close()
  })

  it("refuses opening the same owner and key again while it is open", async () => {
    const s = await inquirySetup()
    const first = await s.handle.open(s.request())
    await expect(s.handle.open(s.request())).rejects.toThrow("already has an open inquiry")
    expect(s.handle.list()).toEqual([first])
    await s.handle.withdraw(first.key)
    const second = await s.handle.open(s.request())
    expect(second.id).not.toBe(first.id)
    expect(s.hub.inquiries.open().map((item) => item.id)).toEqual([second.id])
    await s.close()
  })

  it("refuses choices with an invalid id or more than five choices", async () => {
    const s = await inquirySetup()
    await expect(s.handle.open(s.request({ choices: [choice("Yes")] }))).rejects.toThrow(
      'the inquiry choice "Yes" has an invalid id',
    )
    await expect(
      s.handle.open(
        s.request({
          choices: ["one", "two", "three", "four", "five", "six"].map((id) => choice(id)),
        }),
      ),
    ).rejects.toThrow("the inquiry has more than 5 choices")
    expect(s.handle.list()).toEqual([])
    await s.close()
  })

  it("updates the body and data of an open inquiry without moving its expiry", async () => {
    const s = await inquirySetup()
    const inquiry = await s.handle.open(s.request())
    await s.clock.advance(5_000)
    const updated = await s.handle.update(inquiry.key, { body: "new body", data: { x: 2 } })
    expect(updated).toEqual({
      ...inquiry,
      body: "new body",
      data: { x: 2 },
      updatedAt: 15_000,
    })
    expect(s.hub.inquiries.get(inquiry.id)).toEqual(updated)
    expect(s.storage.facility.records("dsh_connector_feed", "inquiries")[inquiry.id]).toEqual(
      updated,
    )
    await expect(s.handle.update("missing", { body: "", data: null })).rejects.toThrow(
      "no open inquiry",
    )
    await expect(
      s.handle.update(inquiry.key, { body: "x", data: undefined as never }),
    ).rejects.toThrow("the inquiry data is not JSON")
    await s.close()
  })

  it("withdraws an open inquiry and refuses withdrawing it twice", async () => {
    const s = await inquirySetup()
    const inquiry = await s.handle.open(s.request())
    await s.clock.advance(5_000)
    await s.handle.withdraw(inquiry.key)
    expect(s.hub.inquiries.open()).toEqual([])
    expect(s.hub.inquiries.get(inquiry.id)).toEqual({
      ...inquiry,
      updatedAt: 15_000,
      status: { state: "withdrawn", at: 15_000 },
    })
    await expect(s.handle.withdraw(inquiry.key)).rejects.toThrow("no open inquiry")
    await s.close()
  })

  it("stores the answer, then calls the owner with the inquiry and answer", async () => {
    const s = await inquirySetup()
    const inquiry = await s.handle.open(s.request())
    await s.clock.advance(5_000)
    const result = await s.hub.inquiries.answer(inquiry.id, "yes", {
      surface: "discord",
      who: "owner-1",
    })
    const answer = {
      choice: "yes",
      at: 15_000,
      origin: { surface: "discord", who: "owner-1" },
    }
    const answered = {
      ...inquiry,
      updatedAt: 15_000,
      status: { state: "answered" as const, answer },
    }
    expect(result).toEqual({ ok: true, inquiry: answered })
    expect(s.hub.inquiries.get(inquiry.id)).toEqual(answered)
    expect(s.storage.facility.records("dsh_connector_feed", "inquiries")[inquiry.id]).toEqual(
      answered,
    )
    expect(s.answered).toEqual([{ inquiry: answered, answer }])
    expect(await s.hub.inquiries.answer(inquiry.id, "no", { surface: "web" })).toEqual({
      ok: false,
      reason: "closed",
    })
    await s.close()
  })

  it("refuses answers for missing inquiries, closed ones, unknown choices and missing owners", async () => {
    const s = await inquirySetup()
    expect(await s.hub.inquiries.answer("missing", "yes", { surface: "web" })).toEqual({
      ok: false,
      reason: "not-found",
    })
    const inquiry = await s.handle.open(s.request())
    expect(await s.hub.inquiries.answer(inquiry.id, "maybe", { surface: "web" })).toEqual({
      ok: false,
      reason: "unknown-choice",
    })
    expect(s.hub.inquiries.get(inquiry.id)?.status).toEqual({ state: "open" })
    expect(s.answered).toEqual([])
    s.handle.dispose()
    expect(await s.hub.inquiries.answer(inquiry.id, "maybe", { surface: "web" })).toEqual({
      ok: false,
      reason: "unknown-choice",
    })
    expect(await s.hub.inquiries.answer(inquiry.id, "yes", { surface: "web" })).toEqual({
      ok: false,
      reason: "no-owner",
    })
    const replacement = s.hub.inquiries.registerOwner({
      id: "owner",
      async answered(target, answer) {
        s.answered.push({ inquiry: target, answer })
      },
    })
    const result = await s.hub.inquiries.answer(inquiry.id, "yes", { surface: "web" })
    expect(result.ok).toBe(true)
    expect(s.answered).toHaveLength(1)
    replacement.dispose()
    await s.close()
  })

  it("keeps the answer when the owner callback throws and warns", async () => {
    const warnings: string[] = []
    const s = await inquirySetup({
      warn: (message) => warnings.push(message),
      answered: async () => {
        throw new Error("callback broke")
      },
    })
    const inquiry = await s.handle.open(s.request())
    const result = await s.hub.inquiries.answer(inquiry.id, "no", { surface: "web" })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.inquiry.status).toEqual({
      state: "answered",
      answer: { choice: "no", at: 10_000, origin: { surface: "web" } },
    })
    expect(s.hub.inquiries.get(inquiry.id)?.status.state).toBe("answered")
    expect(s.answered).toHaveLength(1)
    expect(warnings.some((message) => message.includes("callback broke"))).toBe(true)
    await s.close()
  })

  it("expires an open inquiry at its deadline, calls the owner and closes it", async () => {
    const s = await inquirySetup()
    const inquiry = await s.handle.open(s.request())
    await s.clock.advance(INQUIRY_MIN_TTL_MS - 1)
    expect(s.hub.inquiries.get(inquiry.id)?.status).toEqual({ state: "open" })
    expect(s.expired).toEqual([])
    await s.clock.advance(1)
    const expired = {
      ...inquiry,
      updatedAt: inquiry.expiresAt,
      status: { state: "expired" as const, at: inquiry.expiresAt },
    }
    expect(s.hub.inquiries.get(inquiry.id)).toEqual(expired)
    expect(s.hub.inquiries.open()).toEqual([])
    expect(s.expired).toEqual([expired])
    expect(await s.hub.inquiries.answer(inquiry.id, "yes", { surface: "web" })).toEqual({
      ok: false,
      reason: "closed",
    })
    const again = await s.handle.open(s.request())
    expect(again.id).not.toBe(inquiry.id)
    await s.close()
  })

  it("handles the longest ttl and keeps the expiry callback error from breaking the timer", async () => {
    const warnings: string[] = []
    const s = await inquirySetup({
      warn: (message) => warnings.push(message),
      expired: async () => {
        throw new Error("expiry broke")
      },
    })
    const inquiry = await s.handle.open(s.request({ ttlMs: INQUIRY_MAX_TTL_MS }))
    await s.clock.advance(INQUIRY_MAX_TTL_MS - 1)
    expect(s.hub.inquiries.get(inquiry.id)?.status.state).toBe("open")
    await s.clock.advance(1)
    expect(s.hub.inquiries.get(inquiry.id)?.status).toEqual({
      state: "expired",
      at: inquiry.expiresAt,
    })
    expect(s.expired).toHaveLength(1)
    expect(warnings.some((message) => message.includes("expiry broke"))).toBe(true)
    await s.close()
  })

  it("keeps a settled inquiry for seven days and then sweeps it", async () => {
    const s = await inquirySetup()
    const inquiry = await s.handle.open(s.request())
    await s.hub.inquiries.answer(inquiry.id, "yes", { surface: "web" })
    await s.clock.advance(INQUIRY_RETENTION_MS - 1)
    expect(s.hub.inquiries.get(inquiry.id)?.status.state).toBe("answered")
    await s.clock.advance(1)
    expect(s.hub.inquiries.get(inquiry.id)).toBeUndefined()
    expect(s.handle.list()).toEqual([])
    expect(s.storage.facility.records("dsh_connector_feed", "inquiries")).toEqual({})
    await s.close()
  })

  it("notifies subscribers on changes and stops after the subscription is disposed", async () => {
    const s = await inquirySetup()
    let calls = 0
    const off = s.hub.inquiries.subscribe(() => {
      calls += 1
    })
    const inquiry = await s.handle.open(s.request())
    expect(calls).toBe(1)
    await s.handle.update(inquiry.key, { body: "new", data: null })
    expect(calls).toBe(2)
    await s.hub.inquiries.answer(inquiry.id, "yes", { surface: "web" })
    expect(calls).toBe(3)
    off()
    await s.handle.open(s.request({ key: "thread:2" }))
    expect(calls).toBe(3)
    await s.close()
  })

  it("reloads stored inquiries and re-arms their timers after the runtime is recreated", async () => {
    const storage = await feedStorage()
    const clock = fakeClock()
    let firstId = 0
    const first = await inquirySetup({
      clock,
      storage,
      sharedStorage: true,
      newInquiryId: () => `inq-${++firstId}`,
    })
    const open = await first.handle.open(first.request())
    const settled = await first.handle.open(first.request({ key: "thread:2" }))
    await first.hub.inquiries.answer(settled.id, "yes", { surface: "web" })
    await first.close()
    expect(Object.keys(storage.facility.records("dsh_connector_feed", "inquiries")).sort()).toEqual(
      [open.id, settled.id].sort(),
    )
    let secondId = 2
    const second = await inquirySetup({
      clock,
      storage,
      sharedStorage: true,
      newInquiryId: () => `inq-${++secondId}`,
    })
    expect(second.hub.inquiries.get(open.id)).toEqual(open)
    expect(second.hub.inquiries.get(settled.id)?.status.state).toBe("answered")
    expect(second.hub.inquiries.open().map((item) => item.id)).toEqual([open.id])
    await clock.advance(INQUIRY_MIN_TTL_MS - (clock.now() - open.createdAt))
    expect(second.hub.inquiries.get(open.id)?.status.state).toBe("expired")
    expect(second.expired).toHaveLength(1)
    await second.close()
    await storage.domain.close()
  })
})
