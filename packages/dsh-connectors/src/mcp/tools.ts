import {
  mcpToolDifferences as differences,
  type McpPinnedTool,
  type McpServerTool,
  mcpToolsMatch as match,
  planMcpTools as plan,
} from "../shared/mcp-tools"
import { toolSchema } from "./schema"

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function mcpSchemaProblem(tool: McpServerTool): string | undefined {
  try {
    toolSchema(tool.inputSchema, tool.name)
    return undefined
  } catch (error) {
    return `The arguments of this tool cannot be converted: ${messageOf(error)}`
  }
}

export function planMcpTools(
  serverId: string,
  tools: readonly McpServerTool[],
  previous: readonly McpPinnedTool[],
): readonly McpPinnedTool[] {
  return plan(serverId, tools, previous, mcpSchemaProblem)
}

export function mcpToolsMatch(
  serverId: string,
  pinned: readonly McpPinnedTool[],
  tools: readonly McpServerTool[],
): boolean {
  return match(serverId, pinned, tools, mcpSchemaProblem)
}

export function mcpToolDifferences(
  before: readonly McpPinnedTool[],
  after: readonly McpPinnedTool[],
) {
  return differences(before, after)
}
