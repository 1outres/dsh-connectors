import { describe, expect, it } from "vitest"
import type { SessionClass } from "../src/contract"
import {
  sessionClassKnown,
  sessionClassMatches,
  sessionClassOffered,
  sessionClassProblem,
} from "../src/shared/session-classes"

const classes: readonly SessionClass[] = [
  { id: "main", label: { en: "Main" }, within: ["working", "bot"] },
  { id: "working", label: { en: "Working" }, within: ["bot"] },
  { id: "bot", label: { en: "Bot" } },
]

describe("session classes", () => {
  it("knows the class ids the target kind declares", () => {
    expect(sessionClassKnown(classes, "main")).toBe(true)
    expect(sessionClassKnown(classes, "working")).toBe(true)
    expect(sessionClassKnown(classes, "other")).toBe(false)
    expect(sessionClassKnown(undefined, "main")).toBe(false)
  })

  it("matches the required class itself or a class within it", () => {
    expect(sessionClassMatches(classes, "main", "main")).toBe(true)
    expect(sessionClassMatches(classes, "main", "working")).toBe(true)
    expect(sessionClassMatches(classes, "main", "bot")).toBe(true)
    expect(sessionClassMatches(classes, "working", "bot")).toBe(true)
    expect(sessionClassMatches(classes, "working", "main")).toBe(false)
    expect(sessionClassMatches(classes, "bot", "working")).toBe(false)
    expect(sessionClassMatches(classes, "other", "main")).toBe(false)
    expect(sessionClassMatches(classes, undefined, "main")).toBe(false)
    expect(sessionClassMatches(classes, undefined, undefined)).toBe(true)
    expect(sessionClassMatches(classes, "bot", undefined)).toBe(true)
  })

  it("offers a connector without a session class to every session", () => {
    expect(sessionClassOffered(classes, undefined, "main")).toBe(true)
    expect(sessionClassOffered(classes, "main", undefined)).toBe(true)
    expect(sessionClassOffered(classes, "main", "working")).toBe(true)
    expect(sessionClassOffered(classes, "bot", "working")).toBe(false)
  })

  it("reports unknown classes and cycles among the within lists", () => {
    expect(sessionClassProblem(classes)).toBeUndefined()
    expect(
      sessionClassProblem([{ id: "main", label: { en: "Main" }, within: ["missing"] }]),
    ).toContain('unknown session class "missing"')
    expect(
      sessionClassProblem([
        { id: "main", label: { en: "Main" }, within: ["working"] },
        { id: "working", label: { en: "Working" }, within: ["main"] },
      ]),
    ).toContain("cycle")
    expect(
      sessionClassProblem([{ id: "main", label: { en: "Main" }, within: ["main"] }]),
    ).toContain("cycle")
    expect(
      sessionClassProblem([
        { id: "main", label: { en: "Main" } },
        { id: "main", label: { en: "Again" } },
      ]),
    ).toContain("more than once")
  })
})
