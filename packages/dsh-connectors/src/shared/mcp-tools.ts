import type { ConnectorJson, Permission } from "../contract"

export const MCP_CONNECTOR_TOOL_MAX = 64

export const MCP_RESERVED_TOOL_NAMES = ["accounts", "events_list", "events_ack"] as const

export type McpToolSchema = {
  readonly type: "object"
  readonly [keyword: string]: ConnectorJson
}

export type McpToolAnnotations = Readonly<Record<string, ConnectorJson>>

export type McpServerTool = {
  readonly name: string
  readonly description: string
  readonly inputSchema: McpToolSchema
  readonly annotations?: McpToolAnnotations
}

type McpPinnedToolBase = {
  readonly mcpName: string
  readonly description: string
  readonly inputSchema: McpToolSchema
  readonly annotations?: McpToolAnnotations
}

export type McpUsablePinnedTool = McpPinnedToolBase & {
  readonly name: string
  readonly permission: Permission
}

export type McpUnusablePinnedTool = McpPinnedToolBase & {
  readonly unusable: string
}

export type McpPinnedTool = McpUsablePinnedTool | McpUnusablePinnedTool

export const isMcpToolUsable = (tool: McpPinnedTool): tool is McpUsablePinnedTool =>
  !("unusable" in tool)

export type McpToolDifference =
  | { readonly kind: "added"; readonly mcpName: string }
  | { readonly kind: "removed"; readonly mcpName: string }
  | { readonly kind: "changed"; readonly mcpName: string }

export type McpSchemaProblem = (tool: McpServerTool) => string | undefined

export function mcpToolName(mcpName: string): string {
  const plain = mcpName.toLowerCase().replaceAll(/[^a-z0-9_]/g, "_")
  return /^[a-z]/.test(plain) ? plain : `t_${plain}`
}

export function mcpConnectorToolName(serverId: string, name: string): string {
  return `${serverId}_${name}`
}

export function mcpToolDescription(tool: McpServerTool, name: string): string {
  return name === tool.name ? tool.description : `${tool.description} (MCP tool "${tool.name}")`
}

export function mcpToolPermission(
  tool: McpServerTool,
  previous: Permission | undefined,
): Permission {
  if (previous !== undefined) return previous
  return tool.annotations?.readOnlyHint === true ? "allow" : "ask"
}

function unusableReason(
  serverId: string,
  tool: McpServerTool,
  name: string,
  duplicated: ReadonlySet<string>,
  schemaProblem: McpSchemaProblem,
): string | undefined {
  const full = mcpConnectorToolName(serverId, name)
  if (duplicated.has(name)) {
    return `More than one MCP tool becomes "${full}", so none of them is used`
  }
  if (full.length > MCP_CONNECTOR_TOOL_MAX) {
    return `"${full}" is longer than ${MCP_CONNECTOR_TOOL_MAX} characters`
  }
  if ((MCP_RESERVED_TOOL_NAMES as readonly string[]).includes(name)) {
    return `"${full}" is a tool name the connector platform adds itself`
  }
  return schemaProblem(tool)
}

export function planMcpTools(
  serverId: string,
  tools: readonly McpServerTool[],
  previous: readonly McpPinnedTool[],
  schemaProblem: McpSchemaProblem,
): readonly McpPinnedTool[] {
  const names = tools.map((tool) => mcpToolName(tool.name))
  const seen = new Set<string>()
  const duplicated = new Set<string>()
  for (const name of names) {
    if (seen.has(name)) duplicated.add(name)
    seen.add(name)
  }
  const before = new Map(previous.map((tool) => [tool.mcpName, tool]))
  return tools.map((tool, index): McpPinnedTool => {
    const name = names[index] ?? mcpToolName(tool.name)
    const unusable = unusableReason(serverId, tool, name, duplicated, schemaProblem)
    const base = {
      mcpName: tool.name,
      description: mcpToolDescription(tool, name),
      inputSchema: tool.inputSchema,
      ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
    }
    const previousTool = before.get(tool.name)
    const previousPermission =
      previousTool !== undefined && "permission" in previousTool
        ? previousTool.permission
        : undefined
    return unusable === undefined
      ? {
          ...base,
          name,
          permission: mcpToolPermission(tool, previousPermission),
        }
      : { ...base, unusable }
  })
}

function canonicalValue(value: unknown): string {
  if (value === null) return "null"
  if (Array.isArray(value)) return `[${value.map(canonicalValue).join(",")}]`
  if (typeof value === "object") {
    const entries = Object.entries(value as Readonly<Record<string, unknown>>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalValue(entry)}`)
      .join(",")}}`
  }
  return typeof value === "string" ? JSON.stringify(value) : String(value)
}

export function sameMcpValue(left: unknown, right: unknown): boolean {
  return canonicalValue(left) === canonicalValue(right)
}

const comparableTool = (tool: McpPinnedTool) => ({
  name: "name" in tool ? tool.name : undefined,
  description: tool.description,
  inputSchema: tool.inputSchema,
  annotations: tool.annotations,
  unusable: "unusable" in tool ? tool.unusable : undefined,
})

export function mcpToolSignature(tools: readonly McpPinnedTool[]): string {
  return canonicalValue(tools.map(comparableTool))
}

export function mcpToolDifferences(
  before: readonly McpPinnedTool[],
  after: readonly McpPinnedTool[],
): readonly McpToolDifference[] {
  const old = new Map(before.map((tool) => [tool.mcpName, tool]))
  const next = new Map(after.map((tool) => [tool.mcpName, tool]))
  const names = [...new Set([...old.keys(), ...next.keys()])].sort()
  return names.flatMap((mcpName): readonly McpToolDifference[] => {
    const was = old.get(mcpName)
    const is = next.get(mcpName)
    if (was === undefined) return [{ kind: "added", mcpName }]
    if (is === undefined) return [{ kind: "removed", mcpName }]
    return sameMcpValue(comparableTool(was), comparableTool(is))
      ? []
      : [{ kind: "changed", mcpName }]
  })
}

export function mcpToolsMatch(
  serverId: string,
  pinned: readonly McpPinnedTool[],
  tools: readonly McpServerTool[],
  schemaProblem: McpSchemaProblem,
): boolean {
  const planned = planMcpTools(serverId, tools, pinned, schemaProblem)
  return (
    mcpToolDifferences(pinned.filter(isMcpToolUsable), planned.filter(isMcpToolUsable)).length === 0
  )
}
