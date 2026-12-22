import { describe, expect, it } from "vitest"
import type { AnyConnectorDefinition, ConnectorJson } from "../src/contract"
import { createMcpSource } from "../src/host/mcp/source"
import { planMcpTools } from "../src/mcp/tools"
import {
  initialMcpState,
  type McpServerInput,
  type McpSourceState,
  mcpConfigOf,
} from "../src/shared/mcp-server"
import { connector } from "./support/hub"
import { deadline } from "./support/mcp"

const json = (value: unknown): ConnectorJson => value as ConnectorJson

const httpServer: McpServerInput = {
  id: "notes",
  name: "Notes",
  transport: { kind: "http", url: "https://notes.example/mcp" },
  auth: { kind: "none" },
}

const rawTools = [
  {
    name: "Read Note",
    description: "Read a note",
    inputSchema: { type: "object" as const },
    annotations: { readOnlyHint: true },
  },
]

const activeState = (
  server: McpServerInput,
  over: Partial<McpSourceState> = {},
): McpSourceState => ({
  config: mcpConfigOf(server),
  phase: "active",
  tools: planMcpTools(server.id, rawTools, []),
  ...over,
})

const source = () =>
  createMcpSource({
    fetch: async () => {
      throw new Error("no HTTP in source tests")
    },
    deadline,
    readState: () => undefined,
    writeState: async () => {},
  })

const buildOf = (
  server: McpServerInput,
  state: McpSourceState,
  catalog: (id: string) => AnyConnectorDefinition | undefined = () => undefined,
) => source().build(json(server), json(state), { connector: catalog })

describe("the mcp source", () => {
  it("describes itself and parses its input and state", () => {
    const mcp = source()
    expect(mcp.id).toBe("mcp")
    expect(mcp.label).toEqual({ en: "MCP", ja: "MCP" })
    expect(mcp.icon).toEqual({ kind: "builtin", name: "mcp" })
    expect(mcp.summary?.(httpServer)).toBe("https://notes.example/mcp")
    expect(mcp.title?.(httpServer)).toEqual({ en: httpServer.name })
    expect(mcp.parseInput(json(httpServer))).toEqual({ ok: true, value: httpServer })
    expect(mcp.parseInput(json({ id: "Bad" }))).toMatchObject({ ok: false })
    const state = initialMcpState(httpServer)
    expect(mcp.parseState(json(state))).toEqual({ ok: true, value: state })
    expect(mcp.connectorOf(httpServer)).toBe("notes")
  })

  it("keeps pins when only the name changes and resets them when transport or auth changes", () => {
    const mcp = source()
    const active = activeState(httpServer)
    expect(mcp.reviseState(json(active), json({ ...httpServer, name: "Other" }))).toEqual(active)
    for (const changed of [
      { ...httpServer, transport: { kind: "http", url: "https://other.example/mcp" } },
      { ...httpServer, auth: { kind: "header", header: { kind: "bearer" } } },
      { ...httpServer, id: "other" },
    ]) {
      expect(mcp.reviseState(json(active), json(changed))).toMatchObject({
        phase: "draft",
        config: mcpConfigOf(changed as McpServerInput),
      })
    }
  })

  it("returns a problem while draft and builds the definition once active", () => {
    const draft = buildOf(httpServer, initialMcpState(httpServer))
    expect(draft).toMatchObject({ kind: "problem", unfinished: true })
    const built = buildOf(httpServer, activeState(httpServer))
    expect(built).toMatchObject({ kind: "definition" })
    if (built.kind !== "definition") return
    expect(built.definition.id).toBe("notes")
    expect(built.definition.tools.map((tool) => tool.name)).toEqual(["read_note"])
  })

  it("returns a problem when another connector has the same id or the state is for another input", () => {
    expect(buildOf(httpServer, activeState(httpServer), () => connector("notes"))).toMatchObject({
      kind: "problem",
      problem: { en: 'a connector with the id "notes" is already registered' },
    })
    expect(
      buildOf(
        { ...httpServer, transport: { kind: "http", url: "https://other.example/mcp" } },
        activeState(httpServer),
      ),
    ).toMatchObject({ kind: "problem" })
  })

  it("returns a problem for an OAuth server with no scopes yet", () => {
    const server: McpServerInput = {
      ...httpServer,
      auth: { kind: "oauth", scopes: [] },
    }
    expect(buildOf(server, activeState(server))).toMatchObject({
      kind: "problem",
      problem: { en: "this MCP server has no OAuth scopes yet" },
    })
  })
})
