import { describe, expect, it } from "vitest"
import {
  type Capabilities,
  type CapabilityKey,
  type ConnectorContext,
  type ConnectorRun,
  SecretBytes,
} from "../src/contract"
import {
  buildMcpDefinition,
  MCP_CHANGED_TOOLS_TEXT,
  MCP_RESTARTED_TEXT,
  type McpFetch,
  type McpFetchResponse,
  type McpServerInput,
  type McpServerTool,
  mcpConnector,
  planMcpTools,
} from "../src/modules/mcp"
import { deadline, fakeMcpProcessSpawn } from "./support/mcp"

const jsonHeaders = { "content-type": "application/json" }

const serverTools: readonly McpServerTool[] = [
  {
    name: "Read Note",
    description: "Read a note",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "The note id" } },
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

interface FetchLog {
  readonly url: string
  readonly method: string
  readonly headers: Record<string, string>
  readonly body: unknown
}

function respond(status: number, headers: Record<string, string>, text?: string): McpFetchResponse {
  const bytes = text === undefined ? new Uint8Array(0) : new TextEncoder().encode(text)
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

function fakeServer(options: { readonly tools?: () => readonly McpServerTool[] } = {}) {
  const requests: FetchLog[] = []
  let sessions = 0
  const fetch: McpFetch = async (url, init) => {
    const body =
      init.body === undefined
        ? undefined
        : (JSON.parse(new TextDecoder().decode(init.body)) as Record<string, unknown>)
    requests.push({ url, method: init.method, headers: init.headers, body })
    if (init.method === "DELETE") return respond(204, {})
    const method = typeof body?.method === "string" ? body.method : undefined
    const id = body?.id
    switch (method) {
      case "initialize":
        sessions += 1
        return respond(
          200,
          { ...jsonHeaders, "mcp-session-id": `s${sessions}` },
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion: "2025-06-18",
              capabilities: {},
              serverInfo: { name: "fake", version: "1" },
            },
          }),
        )
      case "notifications/initialized":
        return respond(202, {})
      case "tools/list":
        return respond(
          200,
          jsonHeaders,
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: { tools: options.tools?.() ?? serverTools },
          }),
        )
      case "tools/call": {
        const params = body?.params as { readonly name?: string } | undefined
        return respond(
          200,
          jsonHeaders,
          JSON.stringify({
            jsonrpc: "2.0",
            id,
            result: { content: [{ type: "text", text: `called ${params?.name ?? ""}` }] },
          }),
        )
      }
      default:
        return respond(
          200,
          jsonHeaders,
          JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: "no" } }),
        )
    }
  }
  return { fetch, requests, sessions: () => sessions }
}

const fakeCapabilities = (process: Capabilities["process"]): Capabilities => ({
  process,
  "files.read": {
    root: "",
    async readFile() {
      throw new Error("unused")
    },
  },
  "files.write": {
    root: "",
    async writeFile() {
      throw new Error("unused")
    },
  },
})

const capabilityOf =
  (capabilities: Capabilities) =>
  <K extends CapabilityKey>(key: K): Capabilities[K] =>
    capabilities[key]

function context(
  capabilities: Capabilities,
  overrides: Partial<ConnectorContext> = {},
): ConnectorContext {
  const controller = new AbortController()
  return {
    target: { kind: "bot", id: "b1", title: "Bot" },
    entry: { id: "e1", source: "mcp", connector: "notes", scope: { kind: "global" } },
    settings: {},
    signal: controller.signal,
    capability: capabilityOf(capabilities),
    ...overrides,
  }
}

function runOf(
  attachment: unknown,
  capabilities: Capabilities,
  overrides: Partial<ConnectorRun<unknown, unknown>> = {},
): ConnectorRun<unknown, unknown> {
  const controller = new AbortController()
  return {
    target: { kind: "bot", id: "b1", title: "Bot" },
    entry: { id: "e1", source: "mcp", connector: "notes", scope: { kind: "global" } },
    settings: {},
    signal: controller.signal,
    capability: capabilityOf(capabilities),
    trigger: { kind: "call" },
    attachment,
    ...overrides,
  }
}

const httpServer = (over: Partial<McpServerInput> = {}): McpServerInput => ({
  id: "notes",
  name: "Notes",
  transport: { kind: "http", url: "https://notes.example/mcp" },
  auth: { kind: "none" },
  ...over,
})

const stdioServer = (over: Partial<McpServerInput> = {}): McpServerInput => ({
  id: "files",
  name: "Files",
  transport: {
    kind: "stdio",
    command: "node",
    args: ["server.js"],
    env: { MODE: "read" },
    accountEnv: [],
    cwd: "sub",
    setup: "npm install",
  },
  auth: { kind: "none" },
  ...over,
})

const pinnedOf = (serverId = "notes") => planMcpTools(serverId, serverTools, [])

const toolOf = (definition: ReturnType<typeof buildMcpDefinition>, name: string) => {
  const tool = definition.tools.find((entry) => entry.name === name)
  if (tool === undefined) throw new Error(`there is no tool "${name}"`)
  return tool
}

describe("building an MCP connector definition", () => {
  it("makes schema tools with mapped names, defaults and descriptions", () => {
    const pinned = pinnedOf()
    const definition = buildMcpDefinition({
      server: httpServer(),
      pinned,
      phase: "active",
      fetch: fakeServer().fetch,
      deadline,
    })
    expect(definition).toMatchObject({
      id: "notes",
      name: { en: "Notes" },
      description: { en: "MCP server https://notes.example/mcp" },
      icon: { kind: "builtin", name: "mcp" },
    })
    expect(definition.requires).toBeUndefined()
    expect(
      definition.tools.map((tool) => [
        tool.name,
        tool.description,
        tool.permission,
        tool.readOnly,
        "inputSchema" in tool ? tool.inputSchema : undefined,
      ]),
    ).toEqual([
      [
        "read_note",
        'Read a note (MCP tool "Read Note")',
        { default: "allow" },
        true,
        {
          type: "object",
          properties: { id: { type: "string", description: "The note id" } },
          required: ["id"],
        },
      ],
      [
        "write_note",
        'Write a note (MCP tool "Write Note")',
        { default: "ask" },
        false,
        { type: "object", properties: { id: { type: "string" } } },
      ],
    ])
    const tool = toolOf(definition, "read_note")
    expect(tool.preview({ id: "a", count: 2, nested: { x: true } }, undefined)).toEqual({
      title: "Read Note",
      fields: [
        { label: "id", value: "a" },
        { label: "count", value: "2" },
        { label: "nested", value: '{"x":true}' },
      ],
    })
  })

  it("declares accounts for header and OAuth servers and refuses unknown OAuth scopes", () => {
    const pinned = pinnedOf()
    expect(
      buildMcpDefinition({
        server: httpServer({ auth: { kind: "header", header: { kind: "bearer" } } }),
        pinned,
        phase: "active",
        fetch: fakeServer().fetch,
        deadline,
      }).accounts,
    ).toEqual({ kind: "credential", provider: "mcp-notes" })
    expect(
      buildMcpDefinition({
        server: httpServer({ auth: { kind: "oauth", scopes: [] } }),
        pinned,
        phase: "active",
        oauth: {
          resource: "https://notes.example/mcp",
          resourceMetadataUrl: "https://notes.example/.well-known/oauth-protected-resource",
          authorizationServer: "https://auth.example",
          authorizationEndpoint: "https://auth.example/authorize",
          tokenEndpoint: "https://auth.example/token",
          scopes: ["notes.read"],
          scopesSupported: ["notes.read"],
          tokenEndpointAuthMethods: ["none"],
          discoveredAt: 1,
        },
        fetch: fakeServer().fetch,
        deadline,
      }).accounts,
    ).toEqual({ kind: "oauth", provider: "mcp-notes", scopes: ["notes.read"] })
    expect(() =>
      buildMcpDefinition({
        server: httpServer({ auth: { kind: "oauth", scopes: [] } }),
        pinned,
        phase: "active",
        fetch: fakeServer().fetch,
        deadline,
      }),
    ).toThrow("no OAuth scopes")
  })

  it("requires the process capability and explains setup for stdio servers", () => {
    const pinned = pinnedOf("files")
    const definition = buildMcpDefinition({
      server: stdioServer(),
      pinned,
      phase: "active",
      deadline,
    })
    expect(definition.requires).toEqual({ capabilities: ["process"] })
    expect(definition.preparation?.hint).toEqual({
      en: "The setup command runs only in an isolated target. On the Host it is not run.",
      ja: "setup コマンドは隔離された使い手でだけ実行されます。Host では実行されません。",
    })
  })

  it("declares a secret account for a stdio server that reads account variables", () => {
    const definition = buildMcpDefinition({
      server: stdioServer({
        transport: {
          kind: "stdio",
          command: "node",
          args: ["server.js"],
          env: {},
          accountEnv: ["API_TOKEN"],
        },
      }),
      pinned: pinnedOf("files"),
      phase: "active",
      deadline,
    })
    expect(definition.accounts).toEqual({ kind: "secret", provider: "mcp-files" })
  })

  it("passes account variables to the process and hides them in results and errors", async () => {
    const definition = buildMcpDefinition({
      server: stdioServer({
        transport: {
          kind: "stdio",
          command: "node",
          args: ["server.js"],
          env: { MODE: "read" },
          accountEnv: ["API_TOKEN"],
        },
      }),
      pinned: pinnedOf("files"),
      phase: "active",
      deadline,
    })
    if (definition.attachment === undefined) throw new Error("there is no attachment")
    const spawned = fakeMcpProcessSpawn({
      location: "host",
      tools: serverTools,
      result: { isError: false, content: [{ type: "text", text: "the token is s3cret" }] },
    })
    const capabilities = fakeCapabilities(spawned.capability)
    const opened = await definition.attachment.open(context(capabilities))
    const connection = {
      info: {
        id: "conn-1",
        provider: "mcp-files",
        method: "secret" as const,
        services: ["files"],
        label: "work",
        account: { subject: "conn-1" },
        status: "active" as const,
        createdAt: 1,
        authorizedAt: 1,
      },
      access: {
        kind: "secret",
        values: { API_TOKEN: SecretBytes.from(new TextEncoder().encode("s3cret")) },
      },
    }
    const first = await toolOf(definition, "read_note").execute(
      { id: "a" },
      runOf(opened.value, capabilities, { connection }),
    )
    expect(first).toEqual({ text: "the token is [redacted]" })
    expect(spawned.serverSpecs[0]).toMatchObject({
      env: { MODE: "read", API_TOKEN: "s3cret" },
    })

    const failed = fakeMcpProcessSpawn({
      location: "host",
      tools: serverTools,
      result: { isError: true, content: [{ type: "text", text: "refused s3cret" }] },
    })
    const failedCapabilities = fakeCapabilities(failed.capability)
    const failedOpened = await definition.attachment.open(context(failedCapabilities))
    await expect(
      toolOf(definition, "read_note").execute(
        { id: "a" },
        runOf(failedOpened.value, failedCapabilities, {
          connection: {
            ...connection,
            access: {
              kind: "secret",
              values: { API_TOKEN: SecretBytes.from(new TextEncoder().encode("s3cret")) },
            },
          },
        }),
      ),
    ).rejects.toThrow("refused [redacted]")
    await opened.dispose()
    await failedOpened.dispose()
  })

  it("opens the account before preparing a stdio server that reads account variables", async () => {
    let released = 0
    const definition = buildMcpDefinition({
      server: stdioServer({
        transport: {
          kind: "stdio",
          command: "node",
          args: ["server.js"],
          env: {},
          accountEnv: ["API_TOKEN"],
        },
      }),
      pinned: pinnedOf("files"),
      phase: "active",
      deadline,
      openAccount: async () => {
        return {
          values: { API_TOKEN: SecretBytes.from(new TextEncoder().encode("s3cret")) },
          release: async () => {
            released += 1
          },
        }
      },
    })
    if (definition.preparation === undefined) throw new Error("there is no preparation")
    const spawned = fakeMcpProcessSpawn({ location: "host", tools: serverTools })
    await definition.preparation.prepare(context(fakeCapabilities(spawned.capability)), () => {})
    expect(spawned.serverSpecs[0]).toMatchObject({ env: { API_TOKEN: "s3cret" } })
    expect(released).toBe(1)
  })

  it("keeps one HTTP session per target and account and closes it on dispose", async () => {
    const fake = fakeServer()
    const definition = buildMcpDefinition({
      server: httpServer(),
      pinned: pinnedOf(),
      phase: "active",
      fetch: fake.fetch,
      deadline,
    })
    if (definition.attachment === undefined) throw new Error("there is no attachment")
    const capabilities = fakeCapabilities(fakeMcpProcessSpawn().capability)
    const opened = await definition.attachment.open(context(capabilities))
    const tool = toolOf(definition, "read_note")
    const first = await tool.execute({ id: "a" }, runOf(opened.value, capabilities))
    const second = await tool.execute({ id: "b" }, runOf(opened.value, capabilities))
    expect(first).toEqual({ text: "called Read Note" })
    expect(second).toEqual({ text: "called Read Note" })
    expect(fake.sessions()).toBe(1)
    expect(fake.requests.filter((request) => request.method === "POST")).toHaveLength(5)
    expect(fake.requests.filter((request) => request.method === "DELETE")).toHaveLength(0)
    await opened.dispose()
    expect(fake.requests.filter((request) => request.method === "DELETE")).toHaveLength(1)
    expect(fake.requests[0]?.headers["mcp-session-id"]).toBeUndefined()
    expect(fake.requests.at(-1)?.headers["mcp-session-id"]).toBe("s1")
  })

  it("refuses every tool while changed and records when the server's tools differ", async () => {
    let tools = serverTools
    const fake = fakeServer({ tools: () => tools })
    const definition = buildMcpDefinition({
      server: httpServer(),
      pinned: pinnedOf(),
      phase: "changed",
      fetch: fake.fetch,
      deadline,
    })
    const capabilities = fakeCapabilities(fakeMcpProcessSpawn().capability)
    await expect(
      toolOf(definition, "read_note").execute(
        { id: "a" },
        runOf(
          {
            call: async () => {
              throw new Error("must not be called")
            },
          },
          capabilities,
        ),
      ),
    ).rejects.toThrow(MCP_CHANGED_TOOLS_TEXT)
    expect(fake.requests).toHaveLength(0)

    const changed: string[] = []
    const active = buildMcpDefinition({
      server: httpServer(),
      pinned: pinnedOf(),
      phase: "active",
      fetch: fake.fetch,
      deadline,
      markChanged: async (entryId) => {
        changed.push(entryId)
      },
    })
    if (active.attachment === undefined) throw new Error("there is no attachment")
    const opened = await active.attachment.open(context(capabilities))
    tools = [{ name: "write", description: "Write", inputSchema: { type: "object" } }]
    await expect(
      toolOf(active, "read_note").execute({ id: "a" }, runOf(opened.value, capabilities)),
    ).rejects.toThrow(MCP_CHANGED_TOOLS_TEXT)
    expect(changed).toEqual(["e1"])
    await opened.dispose()
  })

  it("runs stdio setup only on an isolated target and reports a failed setup", async () => {
    const pinned = pinnedOf("files")
    const definition = buildMcpDefinition({
      server: stdioServer(),
      pinned,
      phase: "active",
      deadline,
    })
    if (definition.preparation === undefined) throw new Error("there is no preparation")
    const host = fakeMcpProcessSpawn({ location: "host", tools: serverTools })
    await definition.preparation.prepare(context(fakeCapabilities(host.capability)), () => {})
    expect(host.setupSpecs).toEqual([])
    expect(host.serverSpecs.map((spec) => spec.argv)).toEqual([["node", "server.js"]])
    expect(host.reviews.map((spec) => spec.argv[0])).toEqual(["node"])

    const isolated = fakeMcpProcessSpawn({ location: "isolated", tools: serverTools })
    await definition.preparation.prepare(context(fakeCapabilities(isolated.capability)), () => {})
    expect(isolated.setupSpecs.map((spec) => spec.argv)).toEqual([["bash", "-lc", "npm install"]])
    expect(isolated.reviews.map((spec) => spec.argv[0])).toEqual(["bash", "node"])
    expect(isolated.serverSpecs[0]).toMatchObject({ cwd: "sub", env: { MODE: "read" } })

    const failing = fakeMcpProcessSpawn({
      location: "isolated",
      tools: serverTools,
      setupExitCode: 2,
      setupStderr: "npm not found",
    })
    await expect(
      definition.preparation.prepare(context(fakeCapabilities(failing.capability)), () => {}),
    ).rejects.toThrow(/setup of node failed \(exit 2\): npm not found/)
  })

  it("starts a stdio server once, restarts it after it ends and says so", async () => {
    const spawned = fakeMcpProcessSpawn({ location: "host", tools: serverTools })
    const definition = buildMcpDefinition({
      server: stdioServer({
        transport: { kind: "stdio", command: "node", args: ["server.js"], env: {}, accountEnv: [] },
      }),
      pinned: pinnedOf("files"),
      phase: "active",
      deadline,
    })
    if (definition.attachment === undefined) throw new Error("there is no attachment")
    const capabilities = fakeCapabilities(spawned.capability)
    const opened = await definition.attachment.open(context(capabilities))
    const tool = toolOf(definition, "read_note")
    await tool.execute({}, runOf(opened.value, capabilities))
    await tool.execute({}, runOf(opened.value, capabilities))
    expect(spawned.serverSpecs).toHaveLength(1)
    spawned.processes[0]?.end()
    await new Promise((resolve) => setImmediate(resolve))
    const restarted = await tool.execute({}, runOf(opened.value, capabilities))
    expect(spawned.serverSpecs).toHaveLength(2)
    expect(restarted).toEqual({ text: `${MCP_RESTARTED_TEXT}\n\ncalled Read Note` })
    await opened.dispose()
  })

  it("keeps the public mcpConnector helper to public contract types", () => {
    const definition = mcpConnector({
      id: "notes",
      name: "Notes",
      transport: { kind: "http", url: "https://notes.example/mcp" },
      auth: { kind: "none" },
      tools: pinnedOf(),
      fetch: fakeServer().fetch,
      deadline,
    })
    expect(definition.id).toBe("notes")
    expect(definition.tools.map((tool) => tool.name)).toEqual(["read_note", "write_note"])
    expect(() =>
      mcpConnector({
        id: "notes",
        name: "Notes",
        transport: { kind: "http", url: "https://notes.example/mcp" },
        auth: { kind: "oauth", scopes: [] },
        tools: pinnedOf(),
        fetch: fakeServer().fetch,
        deadline,
      }),
    ).toThrow("no OAuth scopes")
  })
})
