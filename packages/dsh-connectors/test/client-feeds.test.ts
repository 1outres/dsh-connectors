import { describe, expect, it, vi } from "vitest"
import { createHubClient } from "../src/client/feeds"
import { constant, createStore } from "../src/client/observable"
import type { HubRemote } from "../src/client/remote"
import { overview } from "./support/client"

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
  const accounts = {
    forgetClient: vi.fn(() => ok({ id: "mcp-files" })),
  }
  const remote = {
    connectorHubMcp: mcp,
    connectorHubInquiries: inquiries,
    connectorHubAccounts: accounts,
  } as unknown as HubRemote
  const client = createHubClient({
    remote: Promise.resolve(remote),
    generation: constant(undefined),
    origin: () => "https://dsh.example",
  })
  return { client, mcp, inquiries, accounts }
}

describe("the hub client", () => {
  it("passes the overview version when the stream opens again", async () => {
    const generation = createStore<object | undefined>({})
    const cursors: (string | undefined)[] = []
    let first = true
    const watchOverview = vi.fn((cursor: string | undefined) => {
      cursors.push(cursor)
      if (first) {
        first = false
        return {
          dispose: vi.fn(),
          async *[Symbol.asyncIterator]() {
            yield { ...overview, version: "v1" }
          },
        }
      }
      return {
        dispose: vi.fn(),
        async *[Symbol.asyncIterator]() {
          yield { ...overview, version: "v2" }
        },
      }
    })
    const remote = {
      connectorHubEntries: { watchOverview },
    } as unknown as HubRemote
    const client = createHubClient({
      remote: Promise.resolve(remote),
      generation,
      origin: () => "https://dsh.example",
    })
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
    const off = client.overview.subscribe(() => {})
    await settle()
    await settle()
    expect(client.overview.getSnapshot()).toEqual({
      status: "ready",
      value: { ...overview, version: "v1" },
    })
    generation.set({})
    await settle()
    await settle()
    expect(cursors).toEqual([undefined, "v1"])
    off()
  })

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

  it("forgets a registered OAuth client through the accounts Remote", async () => {
    const s = fakeRemote()
    await expect(s.client.accountActions.forgetClient("mcp-files")).resolves.toEqual({
      id: "mcp-files",
    })
    expect(s.accounts.forgetClient).toHaveBeenCalledWith("mcp-files")
  })

  it("turns a refused answer into an error with the Host's message", async () => {
    const s = fakeRemote()
    await expect(s.client.inquiryActions.answer("inq-1", "allow")).rejects.toThrow(/only the owner/)
    expect(s.inquiries.answer).toHaveBeenCalledWith("inq-1", "allow")
  })
})
