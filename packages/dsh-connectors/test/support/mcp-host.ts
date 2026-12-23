import type {
  ConnectorEntry,
  ConnectorJson,
  ProcessSpawn,
  SourceHandle,
  TargetRef,
} from "../../src/contract"
import type { ConnectionGateway } from "../../src/host/connection-gateway"
import { createMcpAccountOpener } from "../../src/host/mcp/account"
import { createMcpOperations } from "../../src/host/mcp/operations"
import { createMcpSource } from "../../src/host/mcp/source"
import type { ConnectorRepository } from "../../src/host/repository"
import type { McpFetch, McpFetchResponse } from "../../src/mcp/fetch"
import {
  type McpServerInput,
  type McpSourceState,
  parseMcpSourceState,
} from "../../src/shared/mcp-server"
import type { McpServerTool } from "../../src/shared/mcp-tools"
import { emptyValues, hubFixture } from "./hub"
import { deadline } from "./mcp"

export const json = (value: unknown): ConnectorJson => value as ConnectorJson

export const serverTools: readonly McpServerTool[] = [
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

export const httpInput = (over: Partial<McpServerInput> = {}): McpServerInput => ({
  id: "notes",
  name: "Notes",
  transport: { kind: "http", url: "https://notes.example/mcp" },
  auth: { kind: "none" },
  ...over,
})

export const stdioInput = (over: Partial<McpServerInput> = {}): McpServerInput => ({
  id: "files",
  name: "Files",
  transport: {
    kind: "stdio",
    command: "node",
    args: ["server.js"],
    env: {},
    accountEnv: [],
    setup: "npm install",
  },
  auth: { kind: "none" },
  ...over,
})

export function respond(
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

export function fakeMcpHttpServer(options: { readonly tools: () => readonly McpServerTool[] }) {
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

export function oauthServer() {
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

export function stateOf(repository: ConnectorRepository, entryId: string): McpSourceState {
  const raw = repository.state(entryId)
  if (raw === undefined) throw new Error(`entry "${entryId}" has no state`)
  const parsed = parseMcpSourceState(raw)
  if (!parsed.ok) throw new Error(parsed.problem.en)
  return parsed.value
}

export function mcpSetup(
  options: {
    readonly fetch?: McpFetch
    readonly gateway?: ConnectionGateway
    readonly processFor?: (
      target: TargetRef,
      entry: ConnectorEntry,
      signal: AbortSignal,
      lifetime: AbortSignal,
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
    openAccount: createMcpAccountOpener({
      entries: fixture.hub.entries,
      repository,
      gateway: fixture.runtime.connections.gateway,
    }),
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

export const addMcpEntry = async (
  hub: ReturnType<typeof mcpSetup>["hub"],
  input: McpServerInput,
  scope: Parameters<ReturnType<typeof mcpSetup>["hub"]["entries"]["add"]>[0]["scope"] = {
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
