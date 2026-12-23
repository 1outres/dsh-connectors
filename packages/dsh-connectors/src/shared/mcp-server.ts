import {
  CONNECTOR_ID,
  type ConnectorJson,
  type ConnectorText,
  OAUTH_CLIENT_AUTH_METHODS,
  type OAuthClientAuthMethod,
  type Parsed,
  PERMISSIONS,
  type Permission,
} from "../contract"
import { isConnectorJsonObject } from "./json"
import type { McpOAuthDiscovery } from "./mcp-oauth"
import { type McpPinnedTool, type McpToolSchema, sameMcpValue } from "./mcp-tools"

export const MCP_SERVER_ID = /^[a-z][a-z0-9_]{0,23}$/

export const MCP_SOURCE_ID = "mcp"

export const MCP_SERVER_NAME_MAX = 64

export const MCP_SERVER_URL_MAX = 2048

export const MCP_HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/

export const MCP_HEADER_VALUE_MAX = 4096

export const MCP_ACCOUNT_TOKEN_MAX = 4096

export const MCP_ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

export const MCP_ENV_NAME_MAX = 64

export const MCP_CONTROL_CHARACTER = /\p{Cc}/u

export const MCP_STDIO_COMMAND_MAX = 1024

export const MCP_STDIO_ARG_MAX = 8192

export const MCP_STDIO_ARGS_MAX = 256

export const MCP_STDIO_ARGS_LENGTH_MAX = 64 * 1024

export const MCP_STDIO_CWD_MAX = 4096

export const MCP_STDIO_ENV_MAX = 64

export const MCP_STDIO_ENV_VALUE_MAX = 8192

export const MCP_STDIO_ACCOUNT_ENV_MAX = 32

export const MCP_STDIO_SETUP_MAX = 64 * 1024

export const MCP_OAUTH_SCOPES_MAX = 32

export const MCP_OAUTH_SCOPE_MAX = 256

const MCP_RESERVED_HEADERS = [
  "accept",
  "authorization",
  "content-type",
  "cookie",
  "host",
  "mcp-protocol-version",
  "mcp-session-id",
] as const

export type McpAuthHeader =
  { readonly kind: "bearer" } | { readonly kind: "header"; readonly name: string }

export type McpServerAuth =
  | { readonly kind: "none" }
  | { readonly kind: "header"; readonly header: McpAuthHeader }
  | { readonly kind: "oauth"; readonly scopes: readonly string[] }

export type McpHttpTransport = {
  readonly kind: "http"
  readonly url: string
  readonly headers?: Readonly<Record<string, string>>
}

export type McpStdioTransport = {
  readonly kind: "stdio"
  readonly command: string
  readonly args: readonly string[]
  readonly cwd?: string
  readonly env: Readonly<Record<string, string>>
  readonly accountEnv: readonly string[]
  readonly setup?: string
}

export type McpServerTransport = McpHttpTransport | McpStdioTransport

export type McpServerInput = {
  readonly id: string
  readonly name: string
  readonly transport: McpServerTransport
  readonly auth: McpServerAuth
  readonly sessions?: Readonly<Record<string, string>>
}

export type McpServerPhase = "draft" | "active" | "changed"

export type McpSourceConfig = {
  readonly id: string
  readonly transport: McpServerTransport
  readonly auth: McpServerAuth
}

export type McpSourceState = {
  readonly config: McpSourceConfig
  readonly phase: McpServerPhase
  readonly tools?: readonly McpPinnedTool[]
  readonly oauth?: McpOAuthDiscovery
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const textProblem = (en: string): ConnectorText => ({ en })

function refused<T>(en: string): Parsed<T> {
  return { ok: false, problem: textProblem(en) }
}

export function mcpProviderIdOf(serverId: string): string {
  return `mcp-${serverId.replaceAll("_", "-")}`
}

export function mcpNeedsAccount(input: McpServerInput): boolean {
  return input.transport.kind === "stdio"
    ? input.transport.accountEnv.length > 0
    : input.auth.kind !== "none"
}

function readUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "" || value.length > MCP_SERVER_URL_MAX) {
    return undefined
  }
  if (!URL.canParse(value)) return undefined
  const url = new URL(value)
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined
  if (url.username !== "" || url.password !== "") return undefined
  if (url.hash !== "") return undefined
  return value
}

function readHeaderName(value: unknown): string | undefined {
  return typeof value === "string" &&
    value !== "" &&
    value.length <= 256 &&
    MCP_HEADER_NAME.test(value) &&
    !(MCP_RESERVED_HEADERS as readonly string[]).includes(value.toLowerCase())
    ? value
    : undefined
}

function readHeaders(value: unknown): Readonly<Record<string, string>> | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) return undefined
  const entries = Object.entries(value)
  if (entries.length > 64) return undefined
  const headers: Record<string, string> = {}
  for (const [name, entry] of entries) {
    const lower = name.toLowerCase()
    if (
      !MCP_HEADER_NAME.test(name) ||
      (MCP_RESERVED_HEADERS as readonly string[]).includes(lower) ||
      Object.hasOwn(headers, lower) ||
      typeof entry !== "string" ||
      entry.length > MCP_HEADER_VALUE_MAX ||
      MCP_CONTROL_CHARACTER.test(entry)
    ) {
      return undefined
    }
    headers[lower] = entry
  }
  return headers
}

function readHttpTransport(value: Readonly<Record<string, unknown>>): McpHttpTransport | undefined {
  const url = readUrl(value.url)
  if (url === undefined) return undefined
  if (Object.keys(value).some((key) => key !== "kind" && key !== "url" && key !== "headers")) {
    return undefined
  }
  const headers = readHeaders(value.headers)
  if (value.headers !== undefined && headers === undefined) return undefined
  return {
    kind: "http",
    url,
    ...(headers === undefined ? {} : { headers }),
  }
}

function readArgs(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined
  if (value.length > MCP_STDIO_ARGS_MAX) return undefined
  let length = 0
  for (const entry of value) {
    if (typeof entry !== "string" || entry.includes("\u0000")) return undefined
    if (entry.length > MCP_STDIO_ARG_MAX) return undefined
    length += entry.length
  }
  if (length > MCP_STDIO_ARGS_LENGTH_MAX) return undefined
  return [...value]
}

function readEnv(value: unknown): Readonly<Record<string, string>> | undefined {
  if (!isRecord(value)) return undefined
  const entries = Object.entries(value)
  if (entries.length > MCP_STDIO_ENV_MAX) return undefined
  const env: Record<string, string> = {}
  for (const [name, entry] of entries) {
    if (
      !MCP_ENV_NAME.test(name) ||
      name.length > MCP_ENV_NAME_MAX ||
      typeof entry !== "string" ||
      entry.includes("\u0000") ||
      entry.length > MCP_STDIO_ENV_VALUE_MAX
    ) {
      return undefined
    }
    env[name] = entry
  }
  return env
}

function readAccountEnv(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined
  if (value.length > MCP_STDIO_ACCOUNT_ENV_MAX) return undefined
  const names: string[] = []
  for (const entry of value) {
    if (
      typeof entry !== "string" ||
      entry.length > MCP_ENV_NAME_MAX ||
      !MCP_ENV_NAME.test(entry) ||
      names.includes(entry)
    ) {
      return undefined
    }
    names.push(entry)
  }
  return names
}

function readStdioTransport(
  value: Readonly<Record<string, unknown>>,
): McpStdioTransport | undefined {
  if (
    Object.keys(value).some(
      (key) =>
        key !== "kind" &&
        key !== "command" &&
        key !== "args" &&
        key !== "cwd" &&
        key !== "env" &&
        key !== "accountEnv" &&
        key !== "setup",
    )
  ) {
    return undefined
  }
  const command = value.command
  if (
    typeof command !== "string" ||
    command === "" ||
    command.length > MCP_STDIO_COMMAND_MAX ||
    MCP_CONTROL_CHARACTER.test(command)
  ) {
    return undefined
  }
  const args = readArgs(value.args)
  if (args === undefined) return undefined
  const env = readEnv(value.env)
  if (env === undefined) return undefined
  const accountEnv = readAccountEnv(value.accountEnv)
  if (accountEnv === undefined) return undefined
  if (accountEnv.some((name) => Object.hasOwn(env, name))) return undefined
  const cwd = value.cwd
  if (
    cwd !== undefined &&
    (typeof cwd !== "string" ||
      cwd === "" ||
      cwd.length > MCP_STDIO_CWD_MAX ||
      MCP_CONTROL_CHARACTER.test(cwd))
  ) {
    return undefined
  }
  const setup = value.setup
  if (
    setup !== undefined &&
    (typeof setup !== "string" || setup.includes("\u0000") || setup.length > MCP_STDIO_SETUP_MAX)
  ) {
    return undefined
  }
  return {
    kind: "stdio",
    command,
    args,
    env,
    accountEnv,
    ...(cwd === undefined ? {} : { cwd }),
    ...(setup === undefined ? {} : { setup }),
  }
}

function readTransport(value: unknown): McpServerTransport | undefined {
  if (!isRecord(value)) return undefined
  if (value.kind === "http") return readHttpTransport(value)
  if (value.kind === "stdio") return readStdioTransport(value)
  return undefined
}

function readScopes(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined
  if (value.length > MCP_OAUTH_SCOPES_MAX) return undefined
  const scopes: string[] = []
  for (const entry of value) {
    if (
      typeof entry !== "string" ||
      entry === "" ||
      entry.length > MCP_OAUTH_SCOPE_MAX ||
      /[\s\p{Cc}]/u.test(entry) ||
      scopes.includes(entry)
    ) {
      return undefined
    }
    scopes.push(entry)
  }
  return scopes
}

function readAuth(value: unknown): McpServerAuth | undefined {
  if (!isRecord(value)) return undefined
  switch (value.kind) {
    case "none":
      return Object.keys(value).length === 1 ? { kind: "none" } : undefined
    case "header": {
      if (Object.keys(value).some((key) => key !== "kind" && key !== "header")) return undefined
      if (!isRecord(value.header)) return undefined
      const header = value.header
      if (header.kind === "bearer" && Object.keys(header).length === 1) {
        return { kind: "header", header: { kind: "bearer" } }
      }
      if (header.kind === "header" && Object.keys(header).length === 2) {
        const name = readHeaderName(header.name)
        if (name === undefined) return undefined
        return { kind: "header", header: { kind: "header", name } }
      }
      return undefined
    }
    case "oauth": {
      if (Object.keys(value).some((key) => key !== "kind" && key !== "scopes")) return undefined
      const scopes = readScopes(value.scopes)
      return scopes === undefined ? undefined : { kind: "oauth", scopes }
    }
    default:
      return undefined
  }
}

function readSessions(value: unknown): Readonly<Record<string, string>> | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) return undefined
  const sessions: Record<string, string> = {}
  for (const [kind, session] of Object.entries(value)) {
    if (
      !CONNECTOR_ID.test(kind) ||
      typeof session !== "string" ||
      session === "" ||
      MCP_CONTROL_CHARACTER.test(session)
    ) {
      return undefined
    }
    sessions[kind] = session
  }
  return sessions
}

function readInput(raw: unknown): McpServerInput | undefined {
  if (!isRecord(raw)) return undefined
  if (
    Object.keys(raw).some(
      (key) =>
        key !== "id" &&
        key !== "name" &&
        key !== "transport" &&
        key !== "auth" &&
        key !== "sessions",
    )
  ) {
    return undefined
  }
  const id = raw.id
  if (typeof id !== "string" || !MCP_SERVER_ID.test(id)) return undefined
  const name = raw.name
  if (
    typeof name !== "string" ||
    name.trim() === "" ||
    name.length > MCP_SERVER_NAME_MAX ||
    MCP_CONTROL_CHARACTER.test(name)
  ) {
    return undefined
  }
  const transport = readTransport(raw.transport)
  if (transport === undefined) return undefined
  const auth = readAuth(raw.auth)
  if (auth === undefined) return undefined
  if (transport.kind === "stdio" && auth.kind !== "none") return undefined
  if (
    transport.kind === "http" &&
    auth.kind === "header" &&
    transport.headers !== undefined &&
    auth.header.kind === "header" &&
    Object.hasOwn(transport.headers, auth.header.name.toLowerCase())
  ) {
    return undefined
  }
  const sessions = readSessions(raw.sessions)
  if (raw.sessions !== undefined && sessions === undefined) return undefined
  return {
    id,
    name: name.trim(),
    transport,
    auth,
    ...(sessions === undefined ? {} : { sessions }),
  }
}

export function parseMcpServerInput(raw: ConnectorJson): Parsed<McpServerInput> {
  const input = readInput(raw)
  return input === undefined
    ? refused("the MCP server configuration is not valid")
    : { ok: true, value: input }
}

export function mcpConfigOf(input: McpServerInput): McpSourceConfig {
  return { id: input.id, transport: input.transport, auth: input.auth }
}

function readMcpToolSchema(value: unknown): value is McpToolSchema {
  return isConnectorJsonObject(value) && value.type === "object"
}

function readPinnedTool(value: unknown): McpPinnedTool | undefined {
  if (!isRecord(value)) return undefined
  const { mcpName, description, inputSchema, annotations, name, permission, unusable } = value
  if (
    typeof mcpName !== "string" ||
    mcpName === "" ||
    typeof description !== "string" ||
    !readMcpToolSchema(inputSchema) ||
    (annotations !== undefined &&
      (!isConnectorJsonObject(annotations) ||
        (annotations.readOnlyHint !== undefined &&
          typeof annotations.readOnlyHint !== "boolean"))) ||
    Object.keys(value).some(
      (key) =>
        key !== "mcpName" &&
        key !== "description" &&
        key !== "inputSchema" &&
        key !== "annotations" &&
        key !== "name" &&
        key !== "permission" &&
        key !== "unusable",
    )
  ) {
    return undefined
  }
  const base = {
    mcpName,
    description,
    inputSchema: inputSchema as McpToolSchema,
    ...(annotations === undefined ? {} : { annotations: { ...annotations } }),
  }
  if (unusable !== undefined) {
    if (
      typeof unusable !== "string" ||
      unusable === "" ||
      name !== undefined ||
      permission !== undefined
    ) {
      return undefined
    }
    return { ...base, unusable }
  }
  if (
    typeof name !== "string" ||
    !/^[a-z][a-z0-9_]*$/.test(name) ||
    typeof permission !== "string" ||
    !(PERMISSIONS as readonly string[]).includes(permission)
  ) {
    return undefined
  }
  return { ...base, name, permission: permission as Permission }
}

function readDiscovery(value: unknown): McpOAuthDiscovery | undefined {
  if (!isRecord(value)) return undefined
  const {
    resource,
    resourceMetadataUrl,
    authorizationServer,
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    revocationEndpoint,
    scopes,
    scopesSupported,
    tokenEndpointAuthMethods,
    discoveredAt,
  } = value
  const texts = [
    resource,
    resourceMetadataUrl,
    authorizationServer,
    authorizationEndpoint,
    tokenEndpoint,
  ]
  if (
    texts.some((entry) => typeof entry !== "string" || entry === "") ||
    !readUrl(resource) ||
    !readUrl(authorizationEndpoint) ||
    !readUrl(tokenEndpoint) ||
    (registrationEndpoint !== undefined &&
      (typeof registrationEndpoint !== "string" || !readUrl(registrationEndpoint))) ||
    (revocationEndpoint !== undefined &&
      (typeof revocationEndpoint !== "string" || !readUrl(revocationEndpoint))) ||
    readScopes(scopes) === undefined ||
    !Array.isArray(scopesSupported) ||
    scopesSupported.some((entry) => typeof entry !== "string" || entry === "") ||
    !Array.isArray(tokenEndpointAuthMethods) ||
    tokenEndpointAuthMethods.some(
      (entry) =>
        typeof entry !== "string" ||
        !(OAUTH_CLIENT_AUTH_METHODS as readonly string[]).includes(entry),
    ) ||
    typeof discoveredAt !== "number" ||
    !Number.isSafeInteger(discoveredAt) ||
    discoveredAt < 0 ||
    Object.keys(value).some(
      (key) =>
        key !== "resource" &&
        key !== "resourceMetadataUrl" &&
        key !== "authorizationServer" &&
        key !== "authorizationEndpoint" &&
        key !== "tokenEndpoint" &&
        key !== "registrationEndpoint" &&
        key !== "revocationEndpoint" &&
        key !== "scopes" &&
        key !== "scopesSupported" &&
        key !== "tokenEndpointAuthMethods" &&
        key !== "discoveredAt",
    )
  ) {
    return undefined
  }
  return {
    resource: resource as string,
    resourceMetadataUrl: resourceMetadataUrl as string,
    authorizationServer: authorizationServer as string,
    authorizationEndpoint: authorizationEndpoint as string,
    tokenEndpoint: tokenEndpoint as string,
    ...(registrationEndpoint === undefined
      ? {}
      : { registrationEndpoint: registrationEndpoint as string }),
    ...(revocationEndpoint === undefined
      ? {}
      : { revocationEndpoint: revocationEndpoint as string }),
    scopes: readScopes(scopes) ?? [],
    scopesSupported: [...(scopesSupported as readonly string[])],
    tokenEndpointAuthMethods: [...(tokenEndpointAuthMethods as readonly OAuthClientAuthMethod[])],
    discoveredAt,
  }
}

function readConfig(value: unknown): McpSourceConfig | undefined {
  if (!isRecord(value)) return undefined
  if (Object.keys(value).some((key) => key !== "id" && key !== "transport" && key !== "auth")) {
    return undefined
  }
  const id = value.id
  if (typeof id !== "string" || !MCP_SERVER_ID.test(id)) return undefined
  const transport = readTransport(value.transport)
  if (transport === undefined) return undefined
  const auth = readAuth(value.auth)
  if (auth === undefined) return undefined
  if (transport.kind === "stdio" && auth.kind !== "none") return undefined
  return { id, transport, auth }
}

function readState(raw: unknown): McpSourceState | undefined {
  if (!isRecord(raw)) return undefined
  if (
    Object.keys(raw).some(
      (key) => key !== "config" && key !== "phase" && key !== "tools" && key !== "oauth",
    )
  ) {
    return undefined
  }
  const config = readConfig(raw.config)
  if (config === undefined) return undefined
  const phase = raw.phase
  if (phase !== "draft" && phase !== "active" && phase !== "changed") return undefined
  let tools: readonly McpPinnedTool[] | undefined
  if (raw.tools !== undefined) {
    if (!Array.isArray(raw.tools)) return undefined
    const parsed: McpPinnedTool[] = []
    for (const entry of raw.tools) {
      const tool = readPinnedTool(entry)
      if (tool === undefined) return undefined
      parsed.push(tool)
    }
    tools = parsed
  }
  if (phase !== "draft" && tools === undefined) return undefined
  const oauth = raw.oauth === undefined ? undefined : readDiscovery(raw.oauth)
  if (raw.oauth !== undefined && oauth === undefined) return undefined
  return {
    config,
    phase,
    ...(tools === undefined ? {} : { tools }),
    ...(oauth === undefined ? {} : { oauth }),
  }
}

export function parseMcpSourceState(raw: ConnectorJson): Parsed<McpSourceState> {
  const state = readState(raw)
  return state === undefined
    ? refused("the stored state of this MCP server is not valid")
    : { ok: true, value: state }
}

export function initialMcpState(input: McpServerInput): McpSourceState {
  return { config: mcpConfigOf(input), phase: "draft" }
}

export function reviseMcpState(previous: McpSourceState, input: McpServerInput): McpSourceState {
  const config = mcpConfigOf(input)
  if (sameMcpValue(previous.config, config)) return { ...previous, config }
  return { config, phase: "draft" }
}

export function mcpServerSummary(input: McpServerInput): string {
  return input.transport.kind === "http"
    ? input.transport.url
    : [input.transport.command, ...input.transport.args].join(" ")
}
