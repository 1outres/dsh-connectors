import type { ConnectorJson, Disposer } from "./json"
import type { ApprovalToken } from "./targets"
import type { ConnectorCaller, ToolJsonSchema, ToolOutcome } from "./tools"

export interface SurfaceTool {
  readonly name: string
  readonly entry: string
  readonly description: string
  readonly inputSchema: ToolJsonSchema
  readonly readOnly: boolean
  readonly mayAsk: boolean
}

export interface SurfaceCall {
  readonly sessionId: string
  readonly sessionClass?: string
  readonly toolName: string
  readonly args: ConnectorJson
  readonly signal: AbortSignal
  readonly caller?: ConnectorCaller
}

export interface TargetSurfaceView {
  tools(sessionClass?: string): readonly SurfaceTool[]
  call(call: SurfaceCall): Promise<ToolOutcome>
  subscribe(listener: () => void): Disposer
}

export type ApprovalDecision =
  | { readonly kind: "approve"; readonly at: number }
  | { readonly kind: "reject"; readonly reason?: string }

export interface ApprovedRun {
  readonly token: ApprovalToken
  readonly decision: ApprovalDecision
  readonly signal: AbortSignal
}
