import type { InferArgs, ParameterSchemaSpec } from "@deepseek-ai/dsh-tools"
import type { Capabilities, CapabilityKey } from "./capabilities"
import type { ConnectorConnection } from "./connections"
import type { ConnectorEntryView } from "./entries"
import type { ConnectorJson, ConnectorJsonObject } from "./json"
import type { ToolPermissionDefault } from "./permissions"
import type { ConnectorSettingValues } from "./settings"
import type { TargetView } from "./targets"

export interface ConnectorContext {
  readonly target: TargetView
  readonly entry: ConnectorEntryView
  readonly settings: ConnectorSettingValues
  readonly signal: AbortSignal
  capability<K extends CapabilityKey>(key: K): Capabilities[K]
}

export type ConnectorTrigger =
  | { readonly kind: "call" }
  | {
      readonly kind: "approval"
      readonly approvedAt: number
      readonly snapshot?: ConnectorJson
    }

export interface ImageInput {
  readonly mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif"
  readonly data: Uint8Array
  readonly name?: string
}

export interface AdmittedImage {
  readonly id: string
  readonly width: number
  readonly height: number
  readonly source: { readonly width: number; readonly height: number }
}

export type ImageAdmission =
  | { readonly ok: true; readonly image: AdmittedImage }
  | { readonly ok: false; readonly reason: string }

export interface ConnectorCaller {
  readonly sessionId: string
  admitImage(image: ImageInput): Promise<ImageAdmission>
}

export interface ConnectorRun<Access, Attachment> extends ConnectorContext {
  readonly trigger: ConnectorTrigger
  readonly caller?: ConnectorCaller
  readonly connection?: ConnectorConnection<Access>
  readonly attachment: Attachment
}

export interface ConnectorPreviewField {
  readonly label: string
  readonly value: string
}

export interface ConnectorPreview {
  readonly title: string
  readonly fields: readonly ConnectorPreviewField[]
  readonly body?: string
}

export interface ToolResult {
  readonly text?: string
  readonly data?: ConnectorJson
  readonly images?: readonly AdmittedImage[]
}

export type ToolOutcome =
  | { readonly kind: "result"; readonly result: ToolResult }
  | { readonly kind: "refused"; readonly reason: string }
  | { readonly kind: "pending"; readonly message: string }

export type Recheck =
  { readonly proceed: true } | { readonly proceed: false; readonly reason: string }

export interface AskTiming {
  readonly waitMs?: number
  readonly ttlMs?: number
}

export const DEFAULT_ASK_WAIT_MS = 60_000
export const DEFAULT_ASK_TTL_MS = 24 * 60 * 60_000
export const MAX_ASK_WAIT_MS = 10 * 60_000
export const MAX_ASK_TTL_MS = 30 * 24 * 60 * 60_000
export const DEFAULT_RESULT_CHARS = 32_000
export const MAX_RESULT_CHARS = 256_000

export interface ToolJsonSchema {
  readonly type: "object"
  readonly [keyword: string]: unknown
}

interface ToolBase<Args, Run> {
  readonly name: string
  readonly description: string
  readonly permission: ToolPermissionDefault
  readonly requires?: readonly CapabilityKey[]
  readonly ask?: AskTiming
  readonly exclusive?: string
  readonly readOnly?: boolean
  readonly maxResultChars?: number
  snapshot?(args: Args, run: Run): Promise<ConnectorJson>
  preview(args: Args, snapshot: ConnectorJson | undefined): ConnectorPreview
  recheck?(args: Args, run: Run): Promise<Recheck>
  execute(args: Args, run: Run): Promise<ToolResult>
}

export interface ParameterTool<S extends ParameterSchemaSpec, Run>
  extends ToolBase<InferArgs<S>, Run> {
  readonly parameters: S
  readonly inputSchema?: never
}

export interface SchemaTool<Run> extends ToolBase<ConnectorJsonObject, Run> {
  readonly inputSchema: ToolJsonSchema
  readonly parameters?: never
}

export type ConnectorTool<Access = unknown, Attachment = undefined> =
  | ParameterTool<ParameterSchemaSpec, ConnectorRun<Access, Attachment>>
  | SchemaTool<ConnectorRun<Access, Attachment>>

export function connectorTools<Access = unknown, Attachment = undefined>() {
  type Run = ConnectorRun<Access, Attachment>
  return {
    tool<const S extends ParameterSchemaSpec>(
      tool: ParameterTool<S, Run>,
    ): ConnectorTool<Access, Attachment> {
      return tool as ParameterTool<ParameterSchemaSpec, Run>
    },
    schemaTool(tool: SchemaTool<Run>): ConnectorTool<Access, Attachment> {
      return tool
    },
  }
}
