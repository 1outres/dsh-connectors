import { describe, expect, it } from "vitest"
import { createEntriesHandlers } from "../src/host/remote/entries"
import { createMcpHandlers } from "../src/host/remote/mcp"
import { deadline } from "./support/mcp"
import {
  addMcpEntry,
  fakeMcpHttpServer,
  httpInput,
  json,
  mcpSetup,
  serverTools,
  stateOf,
} from "./support/mcp-host"

const owner = { kind: "owner" }
const guest = { kind: "guest" }

function setup(tools = () => serverTools) {
  const server = fakeMcpHttpServer({ tools })
  const s = mcpSetup({ fetch: server.fetch })
  const handlers = createMcpHandlers({
    operations: s.operations,
    entry: (entryId) => s.repository.entry(entryId),
    state: (entryId) => s.repository.state(entryId),
    subscribe: (listener) => s.hub.entries.subscribe(listener),
    deadline,
  })
  return { ...s, handlers }
}

describe("the MCP Remote", () => {
  it("answers only the owner", async () => {
    const s = setup()
    expect(() => s.handlers.view(guest, "e1")).toThrow(/only the owner/)
    await expect(s.handlers.loadTools(undefined, "e1", {})).rejects.toThrow(/only the owner/)
    await expect(s.handlers.pinTools(guest, "e1", {})).rejects.toThrow(/only the owner/)
    await expect(s.handlers.acceptChanges(guest, "e1", {})).rejects.toThrow(/only the owner/)
    await expect(s.handlers.discover(guest, "e1")).rejects.toThrow(/only the owner/)
  })

  it("refuses malformed requests", async () => {
    const s = setup()
    const entry = await addMcpEntry(s.hub, httpInput())
    await expect(s.handlers.loadTools(owner, entry.id, { account: "x" })).rejects.toThrow(
      /not valid/,
    )
    await expect(
      s.handlers.loadTools(owner, entry.id, { target: { kind: "workspace" } }),
    ).rejects.toThrow(/not valid/)
    await expect(s.handlers.pinTools(owner, entry.id, { read: "maybe" })).rejects.toThrow(
      /not valid/,
    )
    expect(() => s.handlers.view(owner, 7)).toThrow(/not valid/)
  })

  it("shows a draft entry, then its loaded tools, then the pinned ones", async () => {
    const s = setup()
    const entry = await addMcpEntry(s.hub, httpInput())
    const read = s.handlers.view(owner, entry.id)
    expect(read()).toEqual({
      kind: "entry",
      view: {
        entryId: entry.id,
        serverId: "notes",
        name: "Notes",
        transport: "http",
        auth: "none",
        load: "server",
        phase: "draft",
      },
    })
    await s.handlers.loadTools(owner, entry.id, {})
    const loaded = read()
    expect(loaded.kind === "entry" && loaded.view.tools?.map((tool) => tool.mcpName)).toEqual([
      "Read Note",
      "Write Note",
    ])
    await s.handlers.pinTools(owner, entry.id, { "Write Note": "disallow" })
    const pinned = read()
    expect(pinned).toMatchObject({ kind: "entry", view: { phase: "active" } })
    expect(
      stateOf(s.repository, entry.id).tools?.find((tool) => tool.mcpName === "Write Note"),
    ).toMatchObject({ permission: "disallow" })
  })

  it("lets the owner choose an account of a draft server before loading its tools", async () => {
    const s = setup()
    const entry = await addMcpEntry(
      s.hub,
      httpInput({ auth: { kind: "header", header: { kind: "bearer" } } }),
    )
    const entries = createEntriesHandlers({
      hub: s.hub,
      insight: s.runtime.insight,
      choices: s.runtime.choices,
    })
    const result = await entries.editEntry(
      owner,
      { kind: "global", targetKind: "workspace" },
      entry.id,
      { kind: "accounts", accounts: ["conn-1"] },
    )
    expect(result).toEqual({ ok: true, entryId: entry.id })
    expect(s.hub.entries.get(entry.id)?.base.accounts).toEqual(["conn-1"])
    expect(s.handlers.view(owner, entry.id)()).toMatchObject({
      kind: "entry",
      view: { phase: "draft", load: "account", provider: "mcp-notes" },
    })
  })

  it("says when the entry is gone or is not an MCP server", async () => {
    const s = setup()
    expect(s.handlers.view(owner, "nothing")()).toEqual({ kind: "missing" })
    await expect(s.handlers.loadTools(owner, "nothing", {})).rejects.toThrow(/no MCP server/)
  })

  it("accepts changed tools and says what changed", async () => {
    let tools = serverTools
    const s = setup(() => tools)
    const entry = await addMcpEntry(s.hub, httpInput())
    await s.handlers.loadTools(owner, entry.id, {})
    await s.handlers.pinTools(owner, entry.id, {})
    await s.handle.writeState(
      entry.id,
      json({ ...stateOf(s.repository, entry.id), phase: "changed" }),
    )
    tools = [{ name: "Read Note", description: "Read a note", inputSchema: { type: "object" } }]
    const result = await s.handlers.acceptChanges(owner, entry.id, {})
    expect(result.differences).toEqual([
      { kind: "changed", mcpName: "Read Note" },
      { kind: "removed", mcpName: "Write Note" },
    ])
    expect(stateOf(s.repository, entry.id).phase).toBe("active")
  })

  it("tells subscribers when the entries change", async () => {
    const s = setup()
    let calls = 0
    const off = s.handlers.subscribe(() => {
      calls += 1
    })
    await addMcpEntry(s.hub, httpInput())
    off()
    expect(calls).toBeGreaterThan(0)
  })
})
