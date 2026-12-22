import type { ConnectorEntry, ConnectorJson, Disposer } from "../../contract"
import {
  MCP_SOURCE_ID,
  mcpConfigOf,
  parseMcpServerInput,
  parseMcpSourceState,
} from "../../shared/mcp-server"
import { mcpToolDifferences, sameMcpValue } from "../../shared/mcp-tools"
import {
  type McpAcceptResult,
  type McpEntryWatch,
  type McpLoadRequest,
  mcpEntryViewOf,
} from "../../shared/mcp-views"
import type { McpLoadOptions, McpOperations } from "../mcp/operations"
import { type RemoteCaller, requireOwner } from "./caller"
import { entryId, mcpLoadRequest, mcpToolPermissions, parsed } from "./schemas"

export const MCP_REMOTE_LOAD_MS = 120_000

export interface McpHandlerDeps {
  readonly operations: Pick<McpOperations, "discover" | "loadTools" | "pinTools" | "acceptChanges">
  entry(entryId: string): ConnectorEntry | undefined
  state(entryId: string): ConnectorJson | undefined
  subscribe(listener: () => void): Disposer
  deadline(ms: number): AbortSignal
}

export interface McpHandlers {
  view(caller: RemoteCaller | undefined, entry: unknown): () => McpEntryWatch
  subscribe(listener: () => void): Disposer
  discover(caller: RemoteCaller | undefined, entry: unknown): Promise<void>
  loadTools(caller: RemoteCaller | undefined, entry: unknown, request: unknown): Promise<void>
  pinTools(caller: RemoteCaller | undefined, entry: unknown, permissions: unknown): Promise<void>
  acceptChanges(
    caller: RemoteCaller | undefined,
    entry: unknown,
    request: unknown,
  ): Promise<McpAcceptResult>
}

const MANAGES = "manages MCP servers"

export function createMcpHandlers(deps: McpHandlerDeps): McpHandlers {
  const idOf = (caller: RemoteCaller | undefined, raw: unknown): string => {
    requireOwner(caller, MANAGES)
    return parsed(entryId, raw, "the entry")
  }
  const recordOf = (id: string) => {
    const entry = deps.entry(id)
    if (entry === undefined || entry.source.id !== MCP_SOURCE_ID) return undefined
    const input = parseMcpServerInput(entry.source.input)
    const rawState = deps.state(id)
    if (!input.ok || rawState === undefined) return undefined
    const state = parseMcpSourceState(rawState)
    if (!state.ok || !sameMcpValue(state.value.config, mcpConfigOf(input.value))) return undefined
    return { input: input.value, state: state.value }
  }
  const watchOf = (id: string): McpEntryWatch => {
    const record = recordOf(id)
    return record === undefined
      ? { kind: "missing" }
      : { kind: "entry", view: mcpEntryViewOf(id, record.input, record.state) }
  }
  const optionsOf = (request: McpLoadRequest): McpLoadOptions => ({
    signal: deps.deadline(MCP_REMOTE_LOAD_MS),
    ...(request.connectionId === undefined ? {} : { connectionId: request.connectionId }),
    ...(request.target === undefined ? {} : { target: request.target }),
  })
  const pinnedOf = (id: string) => recordOf(id)?.state.tools ?? []
  return {
    view(caller, rawEntry) {
      const id = idOf(caller, rawEntry)
      return () => watchOf(id)
    },
    subscribe: (listener) => deps.subscribe(listener),
    async discover(caller, rawEntry) {
      const id = idOf(caller, rawEntry)
      await deps.operations.discover(id, deps.deadline(MCP_REMOTE_LOAD_MS))
    },
    async loadTools(caller, rawEntry, rawRequest) {
      const id = idOf(caller, rawEntry)
      const request = parsed(mcpLoadRequest, rawRequest, "the load request")
      await deps.operations.loadTools(id, optionsOf(request))
    },
    async pinTools(caller, rawEntry, rawPermissions) {
      const id = idOf(caller, rawEntry)
      const permissions = parsed(mcpToolPermissions, rawPermissions, "the tool permissions")
      await deps.operations.pinTools(id, permissions)
    },
    async acceptChanges(caller, rawEntry, rawRequest) {
      const id = idOf(caller, rawEntry)
      const request = parsed(mcpLoadRequest, rawRequest, "the load request")
      const before = pinnedOf(id)
      await deps.operations.acceptChanges(id, optionsOf(request))
      return { differences: mcpToolDifferences(before, pinnedOf(id)) }
    },
  }
}
