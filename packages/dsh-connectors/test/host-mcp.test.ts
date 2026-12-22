import { describe, expect, it } from "vitest"
import type {
  ConnectorAccountRule,
  ConnectorEntry,
  ConnectorJson,
  ProcessSpawn,
  SourceHandle,
  TargetRef,
} from "../src/contract"
import type { ConnectionGateway } from "../src/host/connection-gateway"
import { createMcpOperations } from "../src/host/mcp/operations"
import { createMcpSource } from "../src/host/mcp/source"
import type { ConnectorRepository } from "../src/host/repository"
import { createMcpFetchSender, type McpFetch, type McpFetchResponse } from "../src/mcp/fetch"
import {
  type McpServerInput,
  type McpSourceState,
  parseMcpSourceState,
} from "../src/shared/mcp-server"
import type { McpServerTool } from "../src/shared/mcp-tools"
import { emptyValues, hubFixture, target, targetKind } from "./support/hub"
import { deadline, fakeMcpProcessSpawn } from "./support/mcp"

const json = (value: unknown): ConnectorJson => value as ConnectorJson

const serverTools: readonly McpServerTool[] = [
  {
    name: "Read Note",
    description: "Read a note",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "Write Note",
    description: "Write a note",
    inputSchema: { type: "object", properties: { id: { type: "string" } } },
  },
]

const httpInput = (over: Partial<McpServerInput> = {}): McpServerInput => ({
  id: "notes",
  name: "Notes",
  transport: { kind: "http", url: "https://notes.example/mcp" },
  auth: { kind: "none" },
  ...over,
})

const stdioInput = (over: Partial<McpServerInput> = {}): McpServerInput => ({
  id: "files",
  name: "Files",
  transport: {
    kind: "stdio",
    command: "node",
    args: ["server.js"],
    env: {},
    setup: "npm install",
  },
  auth: { kind: "none" },
  ...over,
})

function respond(
  status: number,
  headers: Record<string, string>,
  body?: unknown,
): McpFetchResponse {
  const text = body === undefined ? "" : JSON.stringify(body)
  const bytes = text === "" ? new Uint8Array(0) : new TextEncoder().encode(text)
  const lower = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  )
  return {
    status,
    headers: {
      forEach(callback) {
        for (const [name, value] of Object.entries(lower)) callback(value, name)
      },
    },
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        if (bytes.byteLength > 0) controller.enqueue(bytes)
        controller.close()
      },
    }),
  }
}

function fakeMcpHttpServer(options: { readonly tools: () => readonly McpServerTool[] }) {
  const requests: { readonly method: string; readonly body: unknown }[] = []
  let sessions = 0
  const fetch: McpFetch = async (_url, init) => {
    const body =
      init.body === undefined
        ? undefined
        : (JSON.parse(new TextDecoder().decode(init.body)) as Record<string, unknown>)
    requests.push({ method: init.method, body })
    if (init.method === "DELETE") return respond(204, {})
    const method = typeof body?.method === "string" ? body.method : undefined
    const id = body?.id
    switch (method) {
      case "initialize":
        sessions += 1
        return respond(
          200,
          { "content-type": "application/json", "mcp-session-id": `s${sessions}` },
          {
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2025-06-18",
              capabilities: {},
              serverInfo: { name: "fake", version: "1" },
            },
          },
        )
      case "notifications/initialized":
        return respond(202, {})
      case "tools/list":
        return respond(
          200,
          { "content-type": "application/json" },
          { jsonrpc: "2.0", id, result: { tools: options.tools() } },
        )
      case "tools/call": {
        const params = body?.params as { readonly name?: string } | undefined
        return respond(
          200,
          { "content-type": "application/json" },
          {
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text: `called ${params?.name ?? ""}` }] },
          },
        )
      }
      default:
        return respond(
          200,
          { "content-type": "application/json" },
          { jsonrpc: "2.0", id, error: { code: -32601, message: "no" } },
        )
    }
  }
  return { fetch, requests, sessions: () => sessions }
}

function oauthServer() {
  const fetch: McpFetch = async (url, init) => {
    if (url === "https://notes.example/mcp" && init.method === "POST") {
      return respond(401, {
        "www-authenticate":
          'Bearer resource_metadata="https://notes.example/.well-known/oauth-protected-resource/mcp"',
      })
    }
    if (url === "https://notes.example/.well-known/oauth-protected-resource/mcp") {
      return respond(
        200,
        {},
        {
          resource: "https://notes.example/mcp",
          authorization_servers: ["https://auth.example"],
          scopes_supported: ["notes.read"],
        },
      )
    }
    if (url === "https://auth.example/.well-known/oauth-authorization-server") {
      return respond(
        200,
        {},
        {
          issuer: "https://auth.example",
          authorization_endpoint: "https://auth.example/authorize",
          token_endpoint: "https://auth.example/token",
          registration_endpoint: "https://auth.example/register",
          code_challenge_methods_supported: ["S256"],
          token_endpoint_auth_methods_supported: ["client_secret_post"],
        },
      )
    }
    return respond(404, {})
  }
  return { fetch }
}

function stateOf(repository: ConnectorRepository, entryId: string): McpSourceState {
  const raw = repository.state(entryId)
  if (raw === undefined) throw new Error(`entry "${entryId}" has no state`)
  const parsed = parseMcpSourceState(raw)
  if (!parsed.ok) throw new Error(parsed.problem.en)
  return parsed.value
}

function setup(
  options: {
    readonly fetch?: McpFetch
    readonly gateway?: ConnectionGateway
    readonly processFor?: (
      target: TargetRef,
      entry: ConnectorEntry,
      signal: AbortSignal,
    ) => ProcessSpawn | undefined
  } = {},
) {
  const warnings: string[] = []
  let repository: ConnectorRepository | undefined
  const fixture = hubFixture({
    wrapRepository: (base) => {
      repository = base
      return base
    },
    now: () => 1000,
    warn: (message) => warnings.push(message),
    ...(options.gateway === undefined ? {} : { connections: options.gateway }),
  })
  if (repository === undefined) throw new Error("the fixture has no repository")
  const fetch =
    options.fetch ??
    (async (): Promise<McpFetchResponse> => {
      throw new Error("no HTTP in this test")
    })
  let handle: SourceHandle | undefined
  const source = createMcpSource({
    fetch,
    deadline,
    readState: (entryId) => repository?.state(entryId),
    writeState: (entryId, state) => {
      if (handle === undefined) throw new Error("the mcp source is not registered")
      return handle.writeState(entryId, state)
    },
    warn: (message) => warnings.push(message),
  })
  handle = fixture.hub.registerSource(source)
  const processFor =
    options.processFor ??
    (() => {
      return undefined
    })
  const operations = createMcpOperations({
    hub: fixture.hub,
    repository,
    gateway: fixture.runtime.connections.gateway,
    fetch,
    deadline,
    now: () => 1234,
    writeState: (entryId, state) => {
      if (handle === undefined) throw new Error("the mcp source is not registered")
      return handle.writeState(entryId, state)
    },
    processFor,
    warn: (message) => warnings.push(message),
  })
  return { ...fixture, repository, handle, operations, warnings, fetch }
}

const addEntry = async (
  hub: ReturnType<typeof setup>["hub"],
  input: McpServerInput,
  scope: Parameters<ReturnType<typeof setup>["hub"]["entries"]["add"]>[0]["scope"] = {
    kind: "global",
  },
  initially?: Readonly<Record<string, boolean>>,
) => {
  const result = await hub.entries.add({
    source: { id: "mcp", input: json(input) },
    scope,
    base: emptyValues(),
    ...(initially === undefined ? {} : { initially }),
  })
  if (!result.ok) throw new Error(JSON.stringify(result.refusal))
  return result.entry
}

const namesOf = (tools: readonly { readonly mcpName: string }[]) =>
  tools.map((tool) => tool.mcpName)

describe("the MCP host operations", () => {
  it("loads tools from an HTTP server and pins them with their default permissions", async () => {
    const server = fakeMcpHttpServer({ tools: () => serverTools })
    const s = setup({ fetch: server.fetch })
    const entry = await addEntry(s.hub, httpInput())
    await s.operations.sync()
    const signal = new AbortController().signal
    const loaded = await s.operations.loadTools(entry.id, { signal })
    expect(namesOf(loaded)).toEqual(["Read Note", "Write Note"])
    expect(loaded.map((tool) => ("permission" in tool ? tool.permission : undefined))).toEqual([
      "allow",
      "ask",
    ])
    expect(stateOf(s.repository, entry.id)).toMatchObject({ phase: "draft" })
    expect(stateOf(s.repository, entry.id).tools).toEqual(loaded)
    await s.operations.pinTools(entry.id)
    expect(stateOf(s.repository, entry.id)).toMatchObject({
      phase: "active",
      tools: loaded,
    })
    await expect(s.operations.loadTools(entry.id, { signal })).rejects.toThrow("draft")

    const other = await addEntry(s.hub, httpInput({ id: "other", name: "Other" }))
    await s.operations.loadTools(other.id, { signal })
    await expect(s.operations.pinTools(other.id, { Missing: "allow" })).rejects.toThrow(
      '"Missing" is not a usable tool',
    )
    await s.operations.pinTools(other.id, { "Read Note": "disallow" })
    expect(
      stateOf(s.repository, other.id).tools?.find((tool) => tool.mcpName === "Read Note"),
    ).toMatchObject({ permission: "disallow" })
  })

  it("accepts changed tools and keeps permissions by the server's tool name", async () => {
    let tools = serverTools
    const server = fakeMcpHttpServer({ tools: () => tools })
    const s = setup({ fetch: server.fetch })
    const entry = await addEntry(s.hub, httpInput())
    const signal = new AbortController().signal
    await s.operations.loadTools(entry.id, { signal })
    await s.operations.pinTools(entry.id, { "Read Note": "allow", "Write Note": "disallow" })
    await s.handle.writeState(
      entry.id,
      json({ ...stateOf(s.repository, entry.id), phase: "changed" }),
    )
    tools = [
      { name: "Read Note", description: "Read it again", inputSchema: { type: "object" } },
      { name: "Delete Note", description: "Delete a note", inputSchema: { type: "object" } },
    ]
    const accepted = await s.operations.acceptChanges(entry.id, { signal })
    expect(accepted.map((tool) => tool.mcpName)).toEqual(["Read Note", "Delete Note"])
    expect(accepted.map((tool) => ("permission" in tool ? tool.permission : undefined))).toEqual([
      "allow",
      "ask",
    ])
    expect(stateOf(s.repository, entry.id)).toMatchObject({ phase: "active" })
    await expect(s.operations.acceptChanges(entry.id, { signal })).rejects.toThrow("changed MCP")
  })

  it("discovers OAuth when the entry is added and registers its provider", async () => {
    const server = oauthServer()
    const s = setup({ fetch: server.fetch })
    const entry = await addEntry(s.hub, httpInput({ auth: { kind: "oauth", scopes: [] } }))
    await s.operations.sync()
    expect(stateOf(s.repository, entry.id).oauth).toMatchObject({
      resource: "https://notes.example/mcp",
      authorizationServer: "https://auth.example",
      scopes: ["notes.read"],
      discoveredAt: 1234,
    })
    const providers = s.hub.accounts.providers()
    expect(providers.map((provider) => provider.id)).toEqual(["mcp-notes"])
    expect(providers[0]).toMatchObject({
      id: "mcp-notes",
      name: "Notes",
      identity: "named",
      method: {
        kind: "oauth",
        client: { kind: "registered", secretSet: false, configured: false },
      },
    })
    const discovery = await s.operations.discover(entry.id)
    expect(discovery.scopes).toEqual(["notes.read"])
    expect(s.warnings).toEqual([])
  })

  it("loads tools with an account through the connection gateway", async () => {
    const server = fakeMcpHttpServer({ tools: () => serverTools })
    const rules: ConnectorAccountRule[] = []
    const sender = createMcpFetchSender({
      fetch: server.fetch,
      url: "https://notes.example/mcp",
      maxResponseBytes: 32 << 20,
      deadline,
    })
    const gateway: ConnectionGateway = {
      info: () => undefined,
      usable: () => [],
      async open(connectionId, rule) {
        rules.push(rule)
        return {
          ok: true,
          connection: {
            info: {
              id: connectionId,
              provider: "mcp-notes",
              method: "credential",
              services: ["notes"],
              label: "work",
              account: { subject: connectionId },
              status: "active",
              createdAt: 1,
              authorizedAt: 1,
            },
            access: { kind: "http", sender },
          },
          release: async () => {},
        }
      },
      subscribe: () => () => {},
    }
    const s = setup({ fetch: server.fetch, gateway })
    const entry = await addEntry(
      s.hub,
      httpInput({ auth: { kind: "header", header: { kind: "bearer" } } }),
    )
    const signal = new AbortController().signal
    await expect(s.operations.loadTools(entry.id, { signal })).rejects.toThrow("choose an account")
    const loaded = await s.operations.loadTools(entry.id, { signal, connectionId: "conn-1" })
    expect(namesOf(loaded)).toEqual(["Read Note", "Write Note"])
    expect(rules).toEqual([{ kind: "credential", provider: "mcp-notes" }])
  })

  it("loads stdio tools through the target's process capability", async () => {
    const spawned = fakeMcpProcessSpawn({ location: "host", tools: serverTools })
    const room = target("r1", "room")
    const s = setup({
      processFor: (targetRef) =>
        targetRef.kind === "room" && targetRef.id === "r1" ? spawned.capability : undefined,
    })
    s.hub.registerTargetKind(targetKind({ id: "room", targets: [room] }))
    const entry = await addEntry(s.hub, stdioInput(), {
      kind: "target",
      target: { kind: "room", id: "r1" },
    })
    const loaded = await s.operations.loadTools(entry.id, {
      signal: new AbortController().signal,
      target: { kind: "room", id: "r1" },
    })
    expect(namesOf(loaded)).toEqual(["Read Note", "Write Note"])
    expect(spawned.setupSpecs).toEqual([])
    expect(spawned.serverSpecs).toHaveLength(1)
    expect(room.kind).toBe("room")
    s.operations.dispose()
  })

  it("runs an added HTTP MCP server end to end and records changed tools", async () => {
    let tools = serverTools
    const server = fakeMcpHttpServer({ tools: () => tools })
    const s = setup({ fetch: server.fetch })
    const roomOne = target("r1", "room")
    const roomTwo = target("r2", "room")
    const handle = s.hub.registerTargetKind(targetKind({ id: "room", targets: [roomOne, roomTwo] }))
    const entry = await addEntry(s.hub, httpInput(), { kind: "global" }, { room: true })
    const signal = new AbortController().signal
    await s.operations.loadTools(entry.id, { signal })
    await s.operations.pinTools(entry.id)
    const first = handle.surface(roomOne)
    expect(first.tools().map((tool) => tool.name)).toContain("notes_read_note")
    const outcome = await first.call({
      sessionId: "s1",
      toolName: "notes_read_note",
      args: { id: "a" },
      signal,
    })
    expect(outcome).toEqual({
      kind: "result",
      result: { text: "called Read Note" },
    })
    expect(
      await first.call({
        sessionId: "s1",
        toolName: "notes_read_note",
        args: {},
        signal,
      }),
    ).toMatchObject({ kind: "refused", reason: /invalid arguments/ })
    tools = [{ name: "Delete Note", description: "Delete", inputSchema: { type: "object" } }]
    const second = handle.surface(roomTwo)
    const changed = await second.call({
      sessionId: "s2",
      toolName: "notes_read_note",
      args: { id: "a" },
      signal,
    })
    expect(changed).toMatchObject({ kind: "refused", reason: /tools of this MCP server changed/ })
    expect(stateOf(s.repository, entry.id).phase).toBe("changed")
  })

  it("runs an added stdio MCP server end to end through a target's process", async () => {
    const spawned = fakeMcpProcessSpawn({ location: "host", tools: serverTools })
    const room = target("r1", "room")
    const s = setup({ processFor: () => spawned.capability })
    const kind = s.hub.registerTargetKind(
      targetKind({
        id: "room",
        targets: [room],
        capabilities: ["process"],
        open: (key) => {
          if (key === "process") return spawned.capability
          throw new Error(`no capability "${key}"`)
        },
      }),
    )
    const entry = await addEntry(s.hub, stdioInput(), {
      kind: "target",
      target: { kind: "room", id: "r1" },
    })
    const signal = new AbortController().signal
    await s.operations.loadTools(entry.id, {
      signal,
      target: { kind: "room", id: "r1" },
    })
    await s.operations.pinTools(entry.id)
    const surface = kind.surface(room)
    const outcome = await surface.call({
      sessionId: "s1",
      toolName: "files_read_note",
      args: { id: "a" },
      signal,
    })
    expect(outcome).toEqual({ kind: "result", result: { text: "called Read Note" } })
    expect(spawned.setupSpecs).toEqual([])
    expect(spawned.serverSpecs).toHaveLength(2)
    s.operations.dispose()
  })
})
