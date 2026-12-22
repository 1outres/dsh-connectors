import { describe, expect, it } from "vitest"
import { checkRule, policiesOf, sortedRules, waitingOf } from "../../src/client/model"
import type { SenderInquiryView, SenderPolicyView } from "../../src/mail/shared/senders"

const rule = (kind: "address" | "domain", value: string) => ({
  match: { kind, value },
  verdict: "allow" as const,
  decidedAt: 1,
  origin: { surface: "web" },
})

describe("a new sender rule", () => {
  it("is checked and normalized before it is sent", () => {
    expect(checkRule({ kind: "address", value: " ", verdict: "allow" })).toEqual({
      ok: false,
      problem: "empty",
    })
    expect(checkRule({ kind: "address", value: "not mail", verdict: "allow" })).toEqual({
      ok: false,
      problem: "address",
    })
    expect(checkRule({ kind: "domain", value: "x", verdict: "deny" })).toEqual({
      ok: false,
      problem: "domain",
    })
    expect(checkRule({ kind: "address", value: " Ann@Example.com ", verdict: "allow" })).toEqual({
      ok: true,
      change: { match: { kind: "address", value: "ann@example.com" }, verdict: "allow" },
      freemail: false,
    })
  })

  it("warns before allowing a whole free-mail domain, but not before denying it", () => {
    expect(checkRule({ kind: "domain", value: "gmail.com", verdict: "allow" })).toMatchObject({
      ok: true,
      freemail: true,
    })
    expect(checkRule({ kind: "domain", value: "gmail.com", verdict: "deny" })).toMatchObject({
      ok: true,
      freemail: false,
    })
    expect(checkRule({ kind: "address", value: "a@gmail.com", verdict: "allow" })).toMatchObject({
      freemail: false,
    })
  })
})

describe("the policies of a connector", () => {
  const view = (connectionId: string, inquiries: readonly SenderInquiryView[] = []) =>
    ({ connectionId, account: connectionId, inquiries }) satisfies SenderPolicyView

  it("follow the accounts the connector uses, in their order", () => {
    const snapshot = { accounts: [view("a"), view("b"), view("c")] }
    expect(policiesOf(snapshot, ["c", "a", "gone"]).map((item) => item.connectionId)).toEqual([
      "c",
      "a",
    ])
  })

  it("sort rules by kind and value and count the senders that wait", () => {
    expect(
      sortedRules([
        rule("domain", "b.com"),
        rule("address", "z@a.com"),
        rule("domain", "a.com"),
      ]).map((item) => item.match.value),
    ).toEqual(["z@a.com", "a.com", "b.com"])
    const waiting = { status: { state: "pending" } } as SenderInquiryView
    const done = { status: { state: "expired", at: 1 } } as SenderInquiryView
    expect(waitingOf(view("a", [waiting, done, waiting]))).toBe(2)
  })
})
