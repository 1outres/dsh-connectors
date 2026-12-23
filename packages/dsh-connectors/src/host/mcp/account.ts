import type { ConnectorContext, ConnectorEntries } from "../../contract"
import { mcpSecretAccessOf } from "../../mcp/auth"
import type { McpAccountValues } from "../../mcp/session-pool"
import { MCP_SOURCE_ID, mcpProviderIdOf, parseMcpServerInput } from "../../shared/mcp-server"
import type { ConnectionGateway } from "../connection-gateway"
import type { ConnectorRepository } from "../repository"

export interface McpAccountOpenerDeps {
  readonly entries: Pick<ConnectorEntries, "resolve">
  readonly repository: Pick<ConnectorRepository, "entry">
  readonly gateway: Pick<ConnectionGateway, "usable" | "open">
}

export function createMcpAccountOpener(
  deps: McpAccountOpenerDeps,
): (context: ConnectorContext) => Promise<McpAccountValues> {
  return async (context) => {
    const stored = deps.repository.entry(context.entry.id)
    if (stored === undefined || stored.source.id !== MCP_SOURCE_ID) {
      throw new Error(`there is no MCP server entry "${context.entry.id}"`)
    }
    const input = parseMcpServerInput(stored.source.input)
    if (!input.ok) throw new Error(input.problem.en)
    if (input.value.transport.kind !== "stdio" || input.value.transport.accountEnv.length === 0) {
      throw new Error("this MCP server needs no account")
    }
    const rule = { kind: "secret" as const, provider: mcpProviderIdOf(input.value.id) }
    const resolved = deps.entries.resolve({
      kind: context.target.kind,
      id: context.target.id,
    })
    const entry = resolved.entries.find((candidate) => candidate.entry.id === context.entry.id)
    if (entry === undefined) {
      throw new Error("this MCP server is not added to this target")
    }
    const chosen = deps.gateway.usable(rule, entry.values.accounts)[0]
    if (chosen === undefined) {
      throw new Error(
        "this MCP server needs an account of this target; sign in and choose one in the connector settings",
      )
    }
    const opened = await deps.gateway.open(chosen, rule, context.signal)
    if (!opened.ok) throw new Error(opened.reason.en)
    try {
      return {
        values: mcpSecretAccessOf(opened.connection.access).values,
        release: opened.release,
      }
    } catch (error) {
      await opened.release()
      throw error
    }
  }
}
