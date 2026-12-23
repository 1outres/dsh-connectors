import {
  MCP_CONTROL_CHARACTER,
  MCP_ENV_NAME,
  MCP_ENV_NAME_MAX,
  MCP_HEADER_NAME,
  MCP_SERVER_ID,
  MCP_SERVER_NAME_MAX,
  MCP_STDIO_ACCOUNT_ENV_MAX,
  type McpServerAuth,
  type McpServerInput,
  type McpServerTransport,
  parseMcpServerInput,
} from "../../shared/mcp-server"

export const MCP_TRANSPORTS = ["http", "stdio"] as const
export type McpTransportKind = (typeof MCP_TRANSPORTS)[number]

export const MCP_AUTHS = ["none", "header", "oauth"] as const
export type McpAuthKind = (typeof MCP_AUTHS)[number]

export const MCP_HEADER_KINDS = ["bearer", "header"] as const
export type McpHeaderKind = (typeof MCP_HEADER_KINDS)[number]

export const ANY_SESSION = ""

export interface McpDraft {
  readonly id: string
  readonly name: string
  readonly sessions: Readonly<Record<string, string>>
  readonly transport: McpTransportKind
  readonly url: string
  readonly headers: string
  readonly command: string
  readonly args: string
  readonly env: string
  readonly accountEnv: string
  readonly cwd: string
  readonly setup: string
  readonly auth: McpAuthKind
  readonly header: McpHeaderKind
  readonly headerName: string
  readonly scopes: string
}

export const EMPTY_MCP_DRAFT: McpDraft = {
  id: "",
  name: "",
  sessions: {},
  transport: "http",
  url: "",
  headers: "",
  command: "",
  args: "",
  env: "",
  accountEnv: "",
  cwd: "",
  setup: "",
  auth: "none",
  header: "bearer",
  headerName: "",
  scopes: "",
}

export type McpDraftField =
  | "id"
  | "name"
  | "url"
  | "headers"
  | "command"
  | "args"
  | "env"
  | "accountEnv"
  | "cwd"
  | "headerName"
  | "scopes"

export type McpDraftIssueKind =
  | "id-empty"
  | "id-format"
  | "id-taken"
  | "name-empty"
  | "name-long"
  | "url"
  | "headers"
  | "command-empty"
  | "command-format"
  | "args"
  | "env"
  | "account-env"
  | "cwd"
  | "header-name"
  | "scopes"
  | "invalid"

export interface McpDraftIssue {
  readonly field?: McpDraftField
  readonly kind: McpDraftIssueKind
}

interface Pair {
  readonly name: string
  readonly value: string
}

const linesOf = (text: string): readonly string[] =>
  text.split("\n").filter((line) => line.trim() !== "")

function pairsOf(text: string, separator: string): readonly (Pair | undefined)[] {
  return linesOf(text).map((line) => {
    const at = line.indexOf(separator)
    const name = line.slice(0, Math.max(at, 0)).trim()
    if (at < 0 || name === "") return undefined
    return { name, value: line.slice(at + separator.length).trim() }
  })
}

const readPairs = (text: string, separator: string): readonly Pair[] =>
  pairsOf(text, separator).filter((pair): pair is Pair => pair !== undefined)

function transportOf(draft: McpDraft): McpServerTransport {
  if (draft.transport === "http") {
    const headers = readPairs(draft.headers, ":")
    return {
      kind: "http",
      url: draft.url.trim(),
      ...(headers.length === 0
        ? {}
        : { headers: Object.fromEntries(headers.map((pair) => [pair.name, pair.value])) }),
    }
  }
  const cwd = draft.cwd.trim()
  return {
    kind: "stdio",
    command: draft.command.trim(),
    args: linesOf(draft.args).map((line) => line.trim()),
    env: Object.fromEntries(readPairs(draft.env, "=").map((pair) => [pair.name, pair.value])),
    accountEnv: linesOf(draft.accountEnv).map((line) => line.trim()),
    ...(cwd === "" ? {} : { cwd }),
    ...(draft.setup.trim() === "" ? {} : { setup: draft.setup }),
  }
}

function authOf(draft: McpDraft): McpServerAuth {
  if (draft.transport === "stdio") return { kind: "none" }
  switch (draft.auth) {
    case "none":
      return { kind: "none" }
    case "header":
      return draft.header === "bearer"
        ? { kind: "header", header: { kind: "bearer" } }
        : { kind: "header", header: { kind: "header", name: draft.headerName.trim() } }
    case "oauth":
      return {
        kind: "oauth",
        scopes: linesOf(draft.scopes.replaceAll(/\s+/g, "\n")).map((line) => line.trim()),
      }
  }
}

function sessionsOf(draft: McpDraft): Readonly<Record<string, string>> | undefined {
  const chosen = Object.entries(draft.sessions).filter(([, value]) => value !== ANY_SESSION)
  return chosen.length === 0 ? undefined : Object.fromEntries(chosen)
}

export function mcpInputOf(draft: McpDraft): McpServerInput {
  const sessions = sessionsOf(draft)
  return {
    id: draft.id.trim(),
    name: draft.name.trim(),
    transport: transportOf(draft),
    auth: authOf(draft),
    ...(sessions === undefined ? {} : { sessions }),
  }
}

function urlIssue(url: string): McpDraftIssue | undefined {
  if (!URL.canParse(url)) return { field: "url", kind: "url" }
  const parsed = new URL(url)
  return parsed.protocol === "https:" || parsed.protocol === "http:"
    ? undefined
    : { field: "url", kind: "url" }
}

function httpIssue(draft: McpDraft): McpDraftIssue | undefined {
  const url = urlIssue(draft.url.trim())
  if (url !== undefined) return url
  const headers = pairsOf(draft.headers, ":")
  if (headers.some((pair) => pair === undefined || !MCP_HEADER_NAME.test(pair.name))) {
    return { field: "headers", kind: "headers" }
  }
  if (draft.auth === "header" && draft.header === "header") {
    if (!MCP_HEADER_NAME.test(draft.headerName.trim())) {
      return { field: "headerName", kind: "header-name" }
    }
  }
  return undefined
}

function stdioIssue(draft: McpDraft): McpDraftIssue | undefined {
  const command = draft.command.trim()
  if (command === "") return { field: "command", kind: "command-empty" }
  if (MCP_CONTROL_CHARACTER.test(command)) return { field: "command", kind: "command-format" }
  if (draft.args.includes("\u0000")) return { field: "args", kind: "args" }
  const env = pairsOf(draft.env, "=")
  if (env.some((pair) => pair === undefined || !MCP_ENV_NAME.test(pair.name))) {
    return { field: "env", kind: "env" }
  }
  const envNames = new Set(readPairs(draft.env, "=").map((pair) => pair.name))
  const accountEnv = linesOf(draft.accountEnv).map((line) => line.trim())
  if (
    accountEnv.length > MCP_STDIO_ACCOUNT_ENV_MAX ||
    accountEnv.some(
      (name) => name.length > MCP_ENV_NAME_MAX || !MCP_ENV_NAME.test(name) || envNames.has(name),
    ) ||
    new Set(accountEnv).size !== accountEnv.length
  ) {
    return { field: "accountEnv", kind: "account-env" }
  }
  if (MCP_CONTROL_CHARACTER.test(draft.cwd)) return { field: "cwd", kind: "cwd" }
  return undefined
}

export function mcpDraftIssue(
  draft: McpDraft,
  taken: readonly string[],
): McpDraftIssue | undefined {
  const id = draft.id.trim()
  if (id === "") return { field: "id", kind: "id-empty" }
  if (!MCP_SERVER_ID.test(id)) return { field: "id", kind: "id-format" }
  if (taken.includes(id)) return { field: "id", kind: "id-taken" }
  const name = draft.name.trim()
  if (name === "") return { field: "name", kind: "name-empty" }
  if (name.length > MCP_SERVER_NAME_MAX) return { field: "name", kind: "name-long" }
  const transport = draft.transport === "http" ? httpIssue(draft) : stdioIssue(draft)
  if (transport !== undefined) return transport
  const parsed = parseMcpServerInput(mcpInputOf(draft))
  if (parsed.ok) return undefined
  return draft.transport === "http" && draft.auth === "oauth"
    ? { field: "scopes", kind: "scopes" }
    : { kind: "invalid" }
}

export function suggestedMcpId(name: string): string {
  const plain = name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "_")
    .replaceAll(/^_+|_+$/g, "")
  const started = /^[a-z]/.test(plain) ? plain : plain === "" ? "" : `mcp_${plain}`
  return started.slice(0, 24).replaceAll(/_+$/g, "")
}
