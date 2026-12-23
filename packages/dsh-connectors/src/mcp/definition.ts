import {
  type AnyConnectorDefinition,
  type ConnectorContext,
  type ConnectorJson,
  type ConnectorPreview,
  connectorTools,
  defineConnector,
} from "../contract"
import type { McpOAuthDiscovery } from "../shared/mcp-oauth"
import { oauthScopesOf } from "../shared/mcp-oauth"
import { type McpServerInput, mcpNeedsAccount, mcpProviderIdOf } from "../shared/mcp-server"
import { isMcpToolUsable, type McpPinnedTool } from "../shared/mcp-tools"
import { MCP_CHANGED_TOOLS_TEXT, MCP_RESTARTED_TEXT } from "./constants"
import type { McpFetch } from "./fetch"
import { mcpResult } from "./results"
import { toolSchema } from "./schema"
import {
  type McpAccountValues,
  type McpAttachmentValue,
  mcpHttpAttachment,
  mcpStdioAttachment,
  mcpStdioPreparation,
} from "./session-pool"

export interface McpDefinitionOptions {
  readonly server: McpServerInput
  readonly pinned: readonly McpPinnedTool[]
  readonly phase: "active" | "changed"
  readonly oauth?: McpOAuthDiscovery
  readonly fetch?: McpFetch
  readonly deadline: (ms: number) => AbortSignal
  readonly markChanged?: (entryId: string) => Promise<void>
  readonly warn?: (message: string) => void
  readonly openAccount?: (context: ConnectorContext) => Promise<McpAccountValues>
}

export interface McpConnectorOptions extends McpServerInput {
  readonly tools: readonly McpPinnedTool[]
  readonly oauth?: McpOAuthDiscovery
  readonly fetch?: McpFetch
  readonly deadline: (ms: number) => AbortSignal
  readonly warn?: (message: string) => void
  readonly openAccount?: (context: ConnectorContext) => Promise<McpAccountValues>
}

function previewText(value: ConnectorJson): string {
  if (typeof value === "string") return value
  const text = JSON.stringify(value)
  if (text === undefined) throw new Error("the tool argument is not JSON")
  return text
}

function previewOf(
  tool: McpPinnedTool,
  args: Readonly<Record<string, ConnectorJson>>,
): ConnectorPreview {
  const fields = Object.entries(args).map(([key, value]) => ({
    label: key,
    value: previewText(value),
  }))
  return { title: tool.mcpName, fields }
}

function serverText(server: McpServerInput): string {
  return server.transport.kind === "http"
    ? `MCP server ${server.transport.url}`
    : `MCP server ${server.transport.command}`
}

function definitionProblem(server: McpServerInput, oauth: McpOAuthDiscovery | undefined) {
  if (server.transport.kind === "stdio" && server.auth.kind !== "none") {
    return new Error("a stdio MCP server has no auth; put its secrets in the environment")
  }
  if (server.auth.kind === "oauth" && oauthScopesOf(server.auth, oauth).length === 0) {
    return new Error("this MCP server has no OAuth scopes yet")
  }
  if (server.transport.kind === "http" && server.auth.kind === "header") {
    const header = server.auth.header
    if (
      header.kind === "header" &&
      server.transport.headers !== undefined &&
      Object.hasOwn(server.transport.headers, header.name.toLowerCase())
    ) {
      return new Error("the auth header is also a static header of this MCP server")
    }
  }
  return undefined
}

export function buildMcpDefinition(options: McpDefinitionOptions): AnyConnectorDefinition {
  const { server } = options
  const problem = definitionProblem(server, options.oauth)
  if (problem !== undefined) throw problem
  const warn = options.warn ?? (() => {})
  const provider = mcpProviderIdOf(server.id)
  const scopes = server.auth.kind === "oauth" ? oauthScopesOf(server.auth, options.oauth) : []
  const tools = connectorTools<unknown, McpAttachmentValue>()
  const markChanged = options.markChanged
  const usable = options.pinned.filter(isMcpToolUsable)
  const attachment =
    server.transport.kind === "http"
      ? (() => {
          const fetch = options.fetch
          if (fetch === undefined) {
            throw new Error("this HTTP MCP server needs a fetch function")
          }
          return mcpHttpAttachment({
            server,
            fetch,
            deadline: options.deadline,
            warn,
            ...(markChanged === undefined ? {} : { markChanged }),
          })
        })()
      : mcpStdioAttachment({
          serverId: server.id,
          transport: server.transport,
          deadline: options.deadline,
          warn,
          ...(markChanged === undefined ? {} : { markChanged }),
        })
  const preparation =
    server.transport.kind === "stdio"
      ? mcpStdioPreparation({
          serverId: server.id,
          transport: server.transport,
          expected: options.pinned,
          deadline: options.deadline,
          warn,
          ...(markChanged === undefined ? {} : { markChanged }),
          ...(options.openAccount === undefined ? {} : { openAccount: options.openAccount }),
        })
      : undefined
  return defineConnector<unknown, McpAttachmentValue>({
    id: server.id,
    name: { en: server.name },
    description: { en: serverText(server) },
    icon: { kind: "builtin", name: "mcp" },
    ...(server.sessions === undefined ? {} : { sessions: { ...server.sessions } }),
    ...(server.auth.kind === "header"
      ? { accounts: { kind: "credential" as const, provider } }
      : server.auth.kind === "oauth"
        ? { accounts: { kind: "oauth" as const, provider, scopes: [...scopes] } }
        : server.transport.kind === "stdio" && server.transport.accountEnv.length > 0
          ? { accounts: { kind: "secret" as const, provider } }
          : {}),
    ...(server.transport.kind === "stdio"
      ? { requires: { capabilities: ["process" as const] } }
      : {}),
    tools: usable.map((tool) =>
      tools.schemaTool({
        name: tool.name,
        description: tool.description,
        permission: { default: tool.permission },
        readOnly: tool.annotations?.readOnlyHint === true,
        inputSchema: toolSchema(tool.inputSchema, tool.name),
        preview: (args) => previewOf(tool, args),
        execute: async (args, run) => {
          if (options.phase === "changed") throw new Error(MCP_CHANGED_TOOLS_TEXT)
          if (mcpNeedsAccount(server) && run.connection === undefined) {
            throw new Error("choose an account before you call this MCP server")
          }
          const outcome = await run.attachment.call({
            ...(run.connection === undefined ? {} : { accountId: run.connection.info.id }),
            access: run.connection?.access,
            expected: options.pinned,
            mcpName: tool.mcpName,
            args,
            signal: run.signal,
          })
          const converted = await mcpResult(outcome.result, run.caller)
          if (!outcome.restarted) return converted
          return {
            ...converted,
            text:
              converted.text === undefined
                ? MCP_RESTARTED_TEXT
                : `${MCP_RESTARTED_TEXT}\n\n${converted.text}`,
          }
        },
      }),
    ),
    attachment,
    ...(preparation === undefined ? {} : { preparation }),
  })
}

export function mcpConnector(options: McpConnectorOptions): AnyConnectorDefinition {
  const { tools, oauth, fetch, deadline, warn, openAccount, ...server } = options
  return buildMcpDefinition({
    server,
    pinned: tools,
    phase: "active",
    deadline,
    ...(oauth === undefined ? {} : { oauth }),
    ...(fetch === undefined ? {} : { fetch }),
    ...(warn === undefined ? {} : { warn }),
    ...(openAccount === undefined ? {} : { openAccount }),
  })
}
