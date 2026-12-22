import { describe, expect, it } from "vitest"
import { readinessDetail, readinessFix, showsReadinessGroup } from "../src/client/models/readiness"
import { asSentence } from "../src/client/pages/texts"

const unavailable = (cause: "accounts" | "consent" | "blocked" | "environment") => ({
  state: "unavailable" as const,
  cause,
  reason: "the environment of notes is not ready",
})

describe("what fixes a connector that is not ready", () => {
  it("is a retry only after a failure, and the fixing action for accounts and consent", () => {
    expect(readinessFix({ state: "failed", reason: "boom", at: 1 }, true)).toEqual({
      kind: "retry",
    })
    expect(readinessFix(unavailable("accounts"), true)).toEqual({ kind: "accounts", signIn: false })
    expect(readinessFix(unavailable("accounts"), false)).toEqual({ kind: "accounts", signIn: true })
    expect(readinessFix(unavailable("consent"), true)).toEqual({ kind: "consent" })
    expect(readinessFix(unavailable("environment"), true)).toEqual({ kind: "none" })
    expect(
      readinessFix({ state: "preparing", since: 1, stage: { kind: "queued", since: 1 } }, true),
    ).toEqual({ kind: "none" })
  })

  it("explains accounts and consent in its own words and other causes with their reason", () => {
    expect(readinessDetail(unavailable("accounts"))).toEqual({ kind: "accounts" })
    expect(readinessDetail(unavailable("consent"))).toEqual({ kind: "consent" })
    expect(readinessDetail(unavailable("environment"))).toEqual({
      kind: "reason",
      reason: "the environment of notes is not ready",
    })
  })

  it("leaves a blocked entry to the block notes of the page", () => {
    expect(showsReadinessGroup(unavailable("blocked"))).toBe(false)
    expect(showsReadinessGroup(unavailable("accounts"))).toBe(true)
    expect(showsReadinessGroup({ state: "ready", since: 1 })).toBe(false)
    expect(showsReadinessGroup(undefined)).toBe(false)
  })

  it("writes a raw reason as a sentence", () => {
    expect(asSentence("the environment is not ready")).toBe("The environment is not ready.")
    expect(asSentence("Done!")).toBe("Done!")
  })
})
