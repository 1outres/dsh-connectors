import { Context } from "@deepseek-ai/cordis"
import { describe, expect, it, vi } from "vitest"
import { SENDERS_REMOTE_CONTRIBUTION } from "../../src/mail/host/remote/registration"
import { createSendersHandlers } from "../../src/mail/host/remote/senders"
import type { SenderApi } from "../../src/mail/host/senders/api"
import { SendersRemoteService } from "../../src/mail/remote/services"
import { SENDERS_REMOTE_METHODS, sendersEndpointId } from "../../src/mail/shared/remote-contract"
import type { SenderPolicyView } from "../../src/mail/shared/senders"

const owner = { kind: "owner" }
const guest = { kind: "guest" }

const view: SenderPolicyView = {
  connectionId: "c1",
  account: "ann@example.com",
  policy: { unknown: "ask", rules: [] },
  inquiries: [],
}

function setup() {
  const api = {
    snapshot: vi.fn(() => ({ accounts: [view] })),
    setUnknown: vi.fn(async () => view),
    putRules: vi.fn(async () => view),
    removeRule: vi.fn(async () => view),
  }
  const listeners = new Set<() => void>()
  const handlers = createSendersHandlers({
    api: api as unknown as SenderApi,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  })
  return { api, handlers, listeners }
}

describe("the sender policy Remote", () => {
  it("answers only the owner", async () => {
    const s = setup()
    expect(() => s.handlers.snapshot(guest)).toThrow(/only the owner/)
    await expect(s.handlers.setUnknown(undefined, "c1", "deny")).rejects.toThrow(/only the owner/)
    await expect(s.handlers.putRules(guest, "c1", [])).rejects.toThrow(/only the owner/)
    await expect(s.handlers.removeRule(guest, "c1", {})).rejects.toThrow(/only the owner/)
    expect(s.api.setUnknown).not.toHaveBeenCalled()
  })

  it("refuses malformed input", async () => {
    const s = setup()
    await expect(s.handlers.setUnknown(owner, "c1", "maybe")).rejects.toThrow(/not valid/)
    await expect(s.handlers.putRules(owner, "c1", [])).rejects.toThrow(/not valid/)
    await expect(
      s.handlers.putRules(owner, "c1", [
        { match: { kind: "domain", value: "example.com" }, verdict: "allow", extra: 1 },
      ]),
    ).rejects.toThrow(/not valid/)
    await expect(s.handlers.removeRule(owner, "c1", { kind: "phone", value: "1" })).rejects.toThrow(
      /not valid/,
    )
    await expect(s.handlers.setUnknown(owner, "", "deny")).rejects.toThrow(/not valid/)
  })

  it("passes changes to the sender policy with the web as their origin", async () => {
    const s = setup()
    expect(s.handlers.snapshot(owner)()).toEqual({ accounts: [view] })
    await s.handlers.setUnknown(owner, "c1", "deny")
    expect(s.api.setUnknown).toHaveBeenCalledWith("c1", "deny")
    const rules = [{ match: { kind: "domain", value: "example.com" }, verdict: "allow" }]
    await s.handlers.putRules(owner, "c1", rules)
    expect(s.api.putRules).toHaveBeenCalledWith("c1", rules, { surface: "web" })
    await s.handlers.removeRule(owner, "c1", { kind: "address", value: "a@example.com" })
    expect(s.api.removeRule).toHaveBeenCalledWith("c1", { kind: "address", value: "a@example.com" })
  })

  it("registers one endpoint per method and a service on a Cordis context", async () => {
    expect(SENDERS_REMOTE_CONTRIBUTION.invocations.map((invocation) => invocation.id)).toEqual(
      SENDERS_REMOTE_METHODS.map(({ method }) => sendersEndpointId(method)),
    )
    expect(SENDERS_REMOTE_CONTRIBUTION.invocations[0]).toMatchObject({
      mode: "stream",
      cancellation: { parameter: "signal" },
    })
    const ctx = new Context()
    const service = new SendersRemoteService(ctx, setup().handlers)
    expect(ctx.get("connectorDefaultSenders")).toBeDefined()
    const prototype = SendersRemoteService.prototype as unknown as Record<string, unknown>
    const methods = Object.getOwnPropertyNames(prototype).filter(
      (name) => name !== "constructor" && typeof prototype[name] === "function",
    )
    expect(methods.sort()).toEqual(SENDERS_REMOTE_METHODS.map(({ method }) => method).sort())
    await expect(service.setUnknown("c1", "deny")).rejects.toThrow(/only the owner/)
  })
})
