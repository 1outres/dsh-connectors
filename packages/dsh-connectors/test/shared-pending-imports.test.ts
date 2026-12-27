import { describe, expect, it } from "vitest"
import { type ImportedPendingCall, MAX_ASK_TTL_MS } from "../src/contract"
import {
  approvedCallTime,
  importedApprovalTimeProblem,
  importedPendingCallProblem,
  pendingCallExpired,
  pendingCallTtlProblem,
} from "../src/shared/pending-imports"

const imported = (over: Partial<ImportedPendingCall> = {}): ImportedPendingCall => ({
  target: { kind: "workspace", id: "w1" },
  entryId: "e1",
  toolName: "wiki_edit",
  args: { page: "p" },
  account: "c1",
  preview: { title: "Edit p?", fields: [] },
  snapshot: { page: "p" },
  sessionId: "s1",
  sessionClass: "main",
  createdAt: 100,
  ttlMs: 1_000,
  ...over,
})

describe("imported pending calls", () => {
  it("accepts a complete call", () => {
    expect(importedPendingCallProblem(imported())).toBeUndefined()
  })

  it("refuses malformed targets and call fields", () => {
    expect(importedPendingCallProblem(imported({ target: null as never }))).toBe(
      "the target must be an object with a kind and an id",
    )
    expect(importedPendingCallProblem(imported({ target: { kind: "", id: "w1" } }))).toBe(
      "the target must have a kind and an id",
    )
    expect(importedPendingCallProblem(imported({ entryId: "" }))).toBe("the entry id must be text")
    expect(importedPendingCallProblem(imported({ toolName: "" }))).toBe(
      "the tool name must be text",
    )
    expect(importedPendingCallProblem(imported({ args: undefined as never }))).toBe(
      "the arguments of the call must be JSON",
    )
    expect(importedPendingCallProblem(imported({ account: "" }))).toBe("the account must be text")
    expect(importedPendingCallProblem(imported({ preview: { title: "", fields: [] } }))).toBe(
      "the preview has no title",
    )
    expect(importedPendingCallProblem(imported({ snapshot: { page: undefined } as never }))).toBe(
      "the snapshot of the call must be JSON",
    )
    expect(importedPendingCallProblem(imported({ sessionId: "" }))).toBe(
      "the session id must be text",
    )
    expect(importedPendingCallProblem(imported({ sessionClass: "" }))).toBe(
      "the session class must be text",
    )
    expect(importedPendingCallProblem(imported({ createdAt: -1 }))).toBe(
      "createdAt must be a non-negative whole number",
    )
    expect(importedPendingCallProblem(imported({ approvedAt: -1 }))).toBe(
      "approvedAt must be a non-negative whole number",
    )
  })

  it("keeps the lifetime inside the ask limits", () => {
    expect(pendingCallTtlProblem(0)).toBe(`ttlMs must be an integer from 1 to ${MAX_ASK_TTL_MS}`)
    expect(pendingCallTtlProblem(0.5)).toBe(`ttlMs must be an integer from 1 to ${MAX_ASK_TTL_MS}`)
    expect(pendingCallTtlProblem(MAX_ASK_TTL_MS + 1)).toBe(
      `ttlMs must be an integer from 1 to ${MAX_ASK_TTL_MS}`,
    )
    expect(pendingCallTtlProblem(1)).toBeUndefined()
    expect(pendingCallTtlProblem(MAX_ASK_TTL_MS)).toBeUndefined()
  })

  it("tells an expired call from a live one", () => {
    expect(pendingCallExpired(100, 1_000, 1_099)).toBe(false)
    expect(pendingCallExpired(100, 1_000, 1_100)).toBe(true)
    expect(pendingCallExpired(100, 1_000, 1_101)).toBe(true)
  })

  it("requires an imported approval to fall between creation and now", () => {
    expect(importedApprovalTimeProblem(100, 99, 200)).toBe("approvedAt cannot be before createdAt")
    expect(importedApprovalTimeProblem(100, 201, 200)).toBe("approvedAt cannot be later than now")
    expect(importedApprovalTimeProblem(100, 100, 200)).toBeUndefined()
    expect(importedApprovalTimeProblem(100, 200, 200)).toBeUndefined()
  })

  it("prefers the imported approval time over the later decision time", () => {
    expect(approvedCallTime(150, 200)).toBe(150)
    expect(approvedCallTime(undefined, 200)).toBe(200)
  })
})
