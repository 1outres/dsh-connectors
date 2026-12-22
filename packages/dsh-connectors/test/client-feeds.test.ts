import { describe, expect, it, vi } from "vitest"
import { createHubClient } from "../src/client/feeds"
import { constant } from "../src/client/observable"
import type { HubRemote } from "../src/client/remote"

const ok = <T>(value: T) => Promise.resolve({ ok: true as const, value })

function fakeRemote() {
  const mcp = {
    watch: vi.fn(),
    discover: vi.fn(() => ok(undefined)),
    loadTools: vi.fn(() => ok(undefined)),
    pinTools: vi.fn(() => ok(undefined)),
    acceptChanges: vi.fn(() => ok({ differences: [] })),
  }
  const inquiries = {
    watch: vi.fn(),
    answer: vi.fn(() =>
      Promise.resolve({
        ok: false as const,
        error: { message: "only the owner of this DSH answers what connectors ask" },
      }),
    ),
  }
  const remote = { connectorHubMcp: mcp, connectorHubInquiries: inquiries } as unknown as HubRemote
  const client = createHubClient({
    remote: Promise.resolve(remote),
    generation: constant(undefined),
    origin: () => "https://dsh.example",
  })
  return { client, mcp, inquiries }
}

describe("the hub client", () => {
  it("sends the MCP operations to the MCP Remote", async () => {
    const s = fakeRemote()
    await s.client.mcpActions.loadTools("e1", { connectionId: "c1" })
    await s.client.mcpActions.pinTools("e1", { read: "allow" })
    await expect(s.client.mcpActions.acceptChanges("e1", {})).resolves.toEqual({
      differences: [],
    })
    await s.client.mcpActions.discover("e1")
    expect(s.mcp.loadTools).toHaveBeenCalledWith("e1", { connectionId: "c1" })
    expect(s.mcp.pinTools).toHaveBeenCalledWith("e1", { read: "allow" })
    expect(s.mcp.discover).toHaveBeenCalledWith("e1")
  })

  it("turns a refused answer into an error with the Host's message", async () => {
    const s = fakeRemote()
    await expect(s.client.inquiryActions.answer("inq-1", "allow")).rejects.toThrow(/only the owner/)
    expect(s.inquiries.answer).toHaveBeenCalledWith("inq-1", "allow")
  })
})
