import { describe, expect, it } from "vitest"
import type { ConnectorJson } from "../src/contract"
import {
  initialMcpState,
  parseMcpServerInput,
  parseMcpSourceState,
  reviseMcpState,
} from "../src/shared/mcp-server"
import {
  type McpServerTool,
  mcpToolDifferences,
  mcpToolsMatch,
  planMcpTools,
} from "../src/shared/mcp-tools"

const httpInput = {
  id: "notes",
  name: "Notes",
  transport: { kind: "http" as const, url: "https://notes.example/mcp" },
  auth: { kind: "none" as const },
}

const stdioInput = {
  id: "files",
  name: "Files",
  transport: {
    kind: "stdio" as const,
    command: "node",
    args: ["server.js"],
    env: { MODE: "read" },
    accountEnv: ["API_TOKEN"],
    cwd: "sub",
    setup: "npm install",
  },
  auth: { kind: "none" as const },
  sessions: { bot: "main" },
}

const tool = (name: string, over: Partial<McpServerTool> = {}): McpServerTool => ({
  name,
  description: `The ${name} tool`,
  inputSchema: { type: "object" },
  ...over,
})

const noSchemaProblem = () => undefined

const parseInput = (value: unknown) => parseMcpServerInput(value as ConnectorJson)

const parseState = (value: unknown) => parseMcpSourceState(value as ConnectorJson)

describe("an MCP server input", () => {
  it("reads http and stdio servers and drops nothing it cannot check", () => {
    expect(parseInput(httpInput)).toEqual({ ok: true, value: httpInput })
    expect(parseInput(stdioInput)).toEqual({ ok: true, value: stdioInput })
    expect(
      parseInput({
        ...httpInput,
        transport: {
          kind: "http",
          url: "https://notes.example/mcp",
          headers: { "X-Tenant": "one" },
        },
        auth: { kind: "header", header: { kind: "header", name: "X-Api-Key" } },
      }),
    ).toMatchObject({ ok: true })
  })

  it("refuses a bad id, name, url, header, stdio field and auth", () => {
    for (const bad of [
      { ...httpInput, id: "Bad" },
      { ...httpInput, id: "a".repeat(25) },
      { ...httpInput, name: "" },
      { ...httpInput, name: "a\nb" },
      { ...httpInput, transport: { kind: "http", url: "ftp://notes.example" } },
      { ...httpInput, transport: { kind: "http", url: "https://u:p@notes.example" } },
      { ...httpInput, transport: { kind: "http", url: "https://notes.example/#a" } },
      {
        ...httpInput,
        transport: {
          kind: "http",
          url: "https://notes.example/mcp",
          headers: { authorization: "secret" },
        },
      },
      {
        ...httpInput,
        auth: { kind: "header", header: { kind: "header", name: "content-type" } },
      },
      {
        ...httpInput,
        transport: { kind: "http", url: "https://notes.example/mcp" },
        auth: { kind: "header" },
      },
      {
        ...stdioInput,
        transport: { ...stdioInput.transport, command: "" },
      },
      {
        ...stdioInput,
        transport: { ...stdioInput.transport, env: { "BAD-NAME": "x" } },
      },
      {
        ...stdioInput,
        transport: { ...stdioInput.transport, args: ["a\u0000b"] },
      },
      {
        ...stdioInput,
        transport: { ...stdioInput.transport, accountEnv: ["1BAD"] },
      },
      {
        ...stdioInput,
        transport: { ...stdioInput.transport, accountEnv: ["API_TOKEN", "API_TOKEN"] },
      },
      {
        ...stdioInput,
        transport: { ...stdioInput.transport, accountEnv: ["MODE"] },
      },
      {
        ...stdioInput,
        transport: {
          kind: "stdio",
          command: "node",
          args: [],
          env: {},
        },
      },
      {
        ...stdioInput,
        auth: { kind: "header", header: { kind: "bearer" } },
      },
      { ...httpInput, sessions: { "Bad-Kind": "main" } },
      { ...httpInput, extra: true },
    ]) {
      expect(parseInput(bad)).toMatchObject({ ok: false })
    }
  })
})

describe("an MCP source state", () => {
  const state = (over: Record<string, unknown> = {}) => ({
    config: { id: httpInput.id, transport: httpInput.transport, auth: httpInput.auth },
    phase: "draft",
    ...over,
  })

  it("starts as a draft with no loaded tools and keeps its pins when the transport stays", () => {
    const input = parseInput(httpInput)
    if (!input.ok) throw new Error("the input is not valid")
    const initial = initialMcpState(input.value)
    expect(initial).toEqual({
      config: { id: "notes", transport: httpInput.transport, auth: httpInput.auth },
      phase: "draft",
    })
    const loaded = {
      ...initial,
      phase: "active" as const,
      tools: [
        {
          mcpName: "read",
          name: "read",
          description: "Read",
          inputSchema: { type: "object" as const },
          permission: "allow" as const,
        },
      ],
    }
    expect(reviseMcpState(loaded, { ...input.value, name: "Other" })).toEqual(loaded)
    expect(
      reviseMcpState(loaded, {
        ...input.value,
        transport: { kind: "http", url: "https://other.example/mcp" },
      }),
    ).toEqual({
      config: {
        id: "notes",
        transport: { kind: "http", url: "https://other.example/mcp" },
        auth: httpInput.auth,
      },
      phase: "draft",
    })
    expect(
      reviseMcpState(loaded, {
        ...input.value,
        auth: { kind: "header", header: { kind: "bearer" } },
      }),
    ).toMatchObject({ phase: "draft" })
  })

  it("reads back what it wrote and refuses malformed state", () => {
    const loaded = {
      ...state(),
      phase: "active",
      tools: [
        {
          mcpName: "read",
          name: "read",
          description: "Read",
          inputSchema: { type: "object" },
          permission: "allow",
        },
        {
          mcpName: "gone",
          description: "Gone",
          inputSchema: { type: "object" },
          unusable: "it cannot be converted",
        },
      ],
    }
    expect(parseState(loaded)).toEqual({ ok: true, value: loaded })
    for (const bad of [
      state({ phase: "other" }),
      { ...state(), phase: "active" },
      { ...state(), tools: [{ mcpName: "a", description: "A", inputSchema: { type: "string" } }] },
      {
        ...state(),
        phase: "active",
        tools: [{ mcpName: "a", description: "A", inputSchema: { type: "object" } }],
      },
      { ...state(), oauth: { resource: "https://x.example" } },
      { ...state(), extra: 1 },
    ]) {
      expect(parseState(bad)).toMatchObject({ ok: false })
    }
  })
})

describe("planning MCP tools", () => {
  it("maps names, defaults permissions and rejects unusable tools", () => {
    const planned = planMcpTools(
      "notes",
      [
        tool("Read Note", { annotations: { readOnlyHint: true } }),
        tool("read note"),
        tool("accounts"),
        tool("a".repeat(60)),
        tool("bad", { inputSchema: { type: "object", pattern: "x" } }),
      ],
      [],
      (entry) => (entry.name === "bad" ? "the schema cannot be converted" : undefined),
    )
    expect(
      planned.map((entry) => [
        entry.mcpName,
        "name" in entry ? entry.name : undefined,
        "permission" in entry ? entry.permission : undefined,
        "unusable" in entry ? entry.unusable : undefined,
      ]),
    ).toEqual([
      [
        "Read Note",
        undefined,
        undefined,
        'More than one MCP tool becomes "notes_read_note", so none of them is used',
      ],
      [
        "read note",
        undefined,
        undefined,
        'More than one MCP tool becomes "notes_read_note", so none of them is used',
      ],
      [
        "accounts",
        undefined,
        undefined,
        '"notes_accounts" is a tool name the connector platform adds itself',
      ],
      [
        "a".repeat(60),
        undefined,
        undefined,
        `"notes_${"a".repeat(60)}" is longer than 64 characters`,
      ],
      ["bad", undefined, undefined, "the schema cannot be converted"],
    ])
    const single = planMcpTools(
      "notes",
      [tool("Read Note", { annotations: { readOnlyHint: true } }), tool("Write Note")],
      [],
      noSchemaProblem,
    )
    expect(single).toMatchObject([
      {
        name: "read_note",
        permission: "allow",
        description: 'The Read Note tool (MCP tool "Read Note")',
      },
      { name: "write_note", permission: "ask" },
    ])
  })

  it("keeps a previous permission by the server's tool name", () => {
    const first = planMcpTools(
      "notes",
      [tool("read", { annotations: { readOnlyHint: true } })],
      [],
      noSchemaProblem,
    )
    const changed = planMcpTools("notes", [tool("read")], first, noSchemaProblem)
    expect(changed[0]).toMatchObject({ name: "read", permission: "allow" })
  })

  it("compares tools without looking at unusable ones", () => {
    const pinned = planMcpTools("notes", [tool("read")], [], noSchemaProblem)
    expect(mcpToolsMatch("notes", pinned, [tool("read")], noSchemaProblem)).toBe(true)
    expect(
      mcpToolsMatch("notes", pinned, [tool("read", { description: "Other" })], noSchemaProblem),
    ).toBe(false)
    expect(
      mcpToolDifferences(
        pinned,
        planMcpTools("notes", [tool("read"), tool("write")], pinned, noSchemaProblem),
      ),
    ).toEqual([{ kind: "added", mcpName: "write" }])
    expect(mcpToolDifferences(pinned, [])).toEqual([{ kind: "removed", mcpName: "read" }])
  })
})
