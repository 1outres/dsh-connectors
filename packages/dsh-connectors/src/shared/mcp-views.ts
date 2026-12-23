import type { Permission, TargetRef } from "../contract"
import {
  type McpServerAuth,
  type McpServerInput,
  type McpServerPhase,
  type McpSourceState,
  mcpNeedsAccount,
  mcpProviderIdOf,
} from "./mcp-server"
import { isMcpToolUsable, type McpPinnedTool, type McpToolDifference } from "./mcp-tools"

export type McpLoadPlace = "server" | "account" | "target"

export type McpToolView =
  | {
      readonly mcpName: string
      readonly name: string
      readonly description: string
      readonly readOnly: boolean
      readonly permission: Permission
    }
  | {
      readonly mcpName: string
      readonly description: string
      readonly readOnly: boolean
      readonly unusable: string
    }

export interface McpOAuthView {
  readonly authorizationServer: string
  readonly scopes: readonly string[]
}

export interface McpEntryView {
  readonly entryId: string
  readonly serverId: string
  readonly name: string
  readonly transport: "http" | "stdio"
  readonly auth: McpServerAuth["kind"]
  readonly provider?: string
  readonly load: McpLoadPlace
  readonly phase: McpServerPhase
  readonly tools?: readonly McpToolView[]
  readonly oauth?: McpOAuthView
}

export type McpEntryWatch =
  { readonly kind: "entry"; readonly view: McpEntryView } | { readonly kind: "missing" }

export interface McpLoadRequest {
  readonly connectionId?: string
  readonly target?: TargetRef
}

export type McpToolPermissions = Readonly<Record<string, Permission>>

export interface McpAcceptResult {
  readonly differences: readonly McpToolDifference[]
}

export function mcpLoadPlaceOf(input: McpServerInput): McpLoadPlace {
  if (input.transport.kind === "stdio") return "target"
  return input.auth.kind === "none" ? "server" : "account"
}

function toolViewOf(tool: McpPinnedTool): McpToolView {
  const readOnly = tool.annotations?.readOnlyHint === true
  if (!isMcpToolUsable(tool)) {
    return {
      mcpName: tool.mcpName,
      description: tool.description,
      readOnly,
      unusable: tool.unusable,
    }
  }
  return {
    mcpName: tool.mcpName,
    name: tool.name,
    description: tool.description,
    readOnly,
    permission: tool.permission,
  }
}

export function mcpEntryViewOf(
  entryId: string,
  input: McpServerInput,
  state: McpSourceState,
): McpEntryView {
  return {
    entryId,
    serverId: input.id,
    name: input.name,
    transport: input.transport.kind,
    auth: input.auth.kind,
    ...(mcpNeedsAccount(input) ? { provider: mcpProviderIdOf(input.id) } : {}),
    load: mcpLoadPlaceOf(input),
    phase: state.phase,
    ...(state.tools === undefined ? {} : { tools: state.tools.map(toolViewOf) }),
    ...(state.oauth === undefined
      ? {}
      : {
          oauth: {
            authorizationServer: state.oauth.authorizationServer,
            scopes: [...state.oauth.scopes],
          },
        }),
  }
}

export const isMcpToolViewUsable = (
  tool: McpToolView,
): tool is Extract<McpToolView, { readonly permission: Permission }> => !("unusable" in tool)
