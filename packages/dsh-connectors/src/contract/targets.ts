import type { Capabilities, CapabilityKey } from "./capabilities"
import type { ConnectorEntryView } from "./entries"
import type { ConnectorJson, ConnectorText, Disposer } from "./json"
import type { Permission } from "./permissions"
import type { ConnectorPreview, ToolOutcome } from "./tools"

export interface TargetRef {
  readonly kind: string
  readonly id: string
}

export interface TargetView extends TargetRef {
  readonly title: string
}

export type TargetLookup =
  | { readonly kind: "target"; readonly target: TargetRef }
  | { readonly kind: "refused"; readonly reason: ConnectorText }
  | { readonly kind: "none" }

export type TargetSurface =
  | { readonly kind: "host"; targetOfSession(sessionId: string): TargetLookup }
  | { readonly kind: "self" }

export interface CapabilityScope {
  readonly target: TargetRef
  readonly entry: ConnectorEntryView
  readonly signal: AbortSignal
  readonly lifetime: AbortSignal
  readonly sessionId?: string
  readonly tool?: string
}

export interface TargetCapabilities {
  readonly keys: readonly CapabilityKey[]
  open<K extends CapabilityKey>(key: K, scope: CapabilityScope): Capabilities[K]
}

export type Admission =
  { readonly admitted: true } | { readonly admitted: false; readonly reason: ConnectorText }

export interface AdmissionRequest {
  readonly target: TargetRef
  readonly entry: ConnectorEntryView
  readonly connector: string
  readonly capabilities: readonly CapabilityKey[]
}

export interface EscalationRequest {
  readonly target: TargetRef
  readonly entry: ConnectorEntryView
  readonly tool: string
  readonly sessionId?: string
  readonly permission: Permission
}

export interface SessionClass {
  readonly id: string
  readonly label: ConnectorText
  readonly within?: readonly string[]
}

export interface ApprovalToken {
  readonly value: string
}

export interface PendingCall {
  readonly token: ApprovalToken
  readonly target: TargetView
  readonly entry: ConnectorEntryView
  readonly tool: string
  readonly toolName: string
  readonly args: ConnectorJson
  readonly account?: string
  readonly preview: ConnectorPreview
  readonly snapshot?: ConnectorJson
  readonly sessionId?: string
  readonly ask: { readonly waitMs: number; readonly ttlMs: number }
}

export interface ApprovalBroker {
  submit(call: PendingCall, signal: AbortSignal): Promise<ToolOutcome>
}

export type ApprovalStrategy =
  { readonly kind: "inline" } | { readonly kind: "deferred"; readonly broker: ApprovalBroker }

export interface TargetKind {
  readonly id: string
  readonly name: ConnectorText
  readonly ownsScope: boolean
  readonly surface: TargetSurface
  readonly approval: ApprovalStrategy
  readonly sessionClasses?: readonly SessionClass[]
  list(): readonly TargetView[]
  subscribe(listener: () => void): Disposer
  capabilities(target: TargetRef): TargetCapabilities
  generation?(target: TargetRef): string | { readonly unavailable: string } | undefined
  admit?(request: AdmissionRequest): Admission
  escalate?(request: EscalationRequest): Permission
}
