import { describe, expect, it } from "vitest"
import type { InquiryAnswer } from "../src/contract"
import { createInquiriesHandlers } from "../src/host/remote/inquiries"
import { INQUIRY_MIN_TTL_MS } from "../src/shared/inquiries"
import { hubFixture } from "./support/hub"

const owner = { kind: "owner" }
const guest = { kind: "guest" }

function setup() {
  let counter = 0
  const fixture = hubFixture({ newInquiryId: () => `inq-${++counter}` })
  const answers: InquiryAnswer[] = []
  const handle = fixture.hub.inquiries.registerOwner({
    id: "senders",
    async answered(_inquiry, answer) {
      answers.push(answer)
    },
  })
  const handlers = createInquiriesHandlers(fixture.hub.inquiries)
  const open = (key: string) =>
    handle.open({
      key,
      title: { en: "Allow this sender?" },
      body: `Mail from ${key}`,
      choices: [
        { id: "allow", label: { en: "Allow" }, tone: "allow" },
        { id: "deny", label: { en: "Deny" }, tone: "deny" },
      ],
      ttlMs: INQUIRY_MIN_TTL_MS,
      context: { connectionId: "c1" },
      data: { secret: "kept on the Host" },
    })
  return { fixture, handle, handlers, answers, open }
}

describe("the inquiries Remote", () => {
  it("answers only the owner", async () => {
    const s = setup()
    expect(() => s.handlers.snapshot(guest)).toThrow(/only the owner/)
    await expect(s.handlers.answer(undefined, "inq-1", "allow")).rejects.toThrow(/only the owner/)
  })

  it("lists open inquiries without the data their owner keeps", async () => {
    const s = setup()
    await s.open("a@example.com")
    await s.open("b@example.com")
    await s.handle.withdraw("b@example.com")
    const snapshot = s.handlers.snapshot(owner)()
    expect(snapshot.inquiries).toEqual([
      {
        id: "inq-1",
        title: { en: "Allow this sender?" },
        body: "Mail from a@example.com",
        choices: [
          { id: "allow", label: { en: "Allow" }, tone: "allow" },
          { id: "deny", label: { en: "Deny" }, tone: "deny" },
        ],
        context: { connectionId: "c1" },
        createdAt: 1000,
        expiresAt: 1000 + INQUIRY_MIN_TTL_MS,
      },
    ])
  })

  it("answers from the web and says why an answer is refused", async () => {
    const s = setup()
    await s.open("a@example.com")
    await expect(s.handlers.answer(owner, "inq-1", "maybe")).resolves.toEqual({
      ok: false,
      problem: expect.objectContaining({ en: expect.stringMatching(/not one of the choices/) }),
    })
    await expect(s.handlers.answer(owner, "inq-1", "allow")).resolves.toEqual({ ok: true })
    expect(s.answers).toEqual([{ choice: "allow", at: 1000, origin: { surface: "web" } }])
    await expect(s.handlers.answer(owner, "inq-1", "deny")).resolves.toMatchObject({
      ok: false,
      problem: { en: expect.stringMatching(/already/) },
    })
    await expect(s.handlers.answer(owner, "inq-9", "deny")).resolves.toMatchObject({
      ok: false,
      problem: { en: expect.stringMatching(/no longer/) },
    })
    await expect(s.handlers.answer(owner, "", "deny")).rejects.toThrow(/not valid/)
  })

  it("tells subscribers when inquiries change", async () => {
    const s = setup()
    let calls = 0
    const off = s.handlers.subscribe(() => {
      calls += 1
    })
    await s.open("a@example.com")
    off()
    expect(calls).toBe(1)
  })
})
