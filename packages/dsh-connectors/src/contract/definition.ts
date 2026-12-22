import type { CapabilityKey } from "./capabilities"
import type { ConnectorAccountRule, ConnectorConnection } from "./connections"
import type { ConnectorJson, ConnectorText, Disposer } from "./json"
import type { ConnectorSettingField } from "./settings"
import type { TargetRef } from "./targets"
import type { ConnectorContext, ConnectorTool } from "./tools"

export const CONNECTOR_ID = /^[a-z][a-z0-9_]{0,31}$/

export type ConnectorIcon =
  | { readonly kind: "builtin"; readonly name: string }
  | { readonly kind: "image"; readonly url: string }

export interface ConnectorRequirements {
  readonly capabilities?: readonly CapabilityKey[]
  readonly connectors?: readonly string[]
  readonly targetKinds?: readonly string[]
}

export interface ConnectorPreparation {
  readonly hint?: ConnectorText
  prepare(context: ConnectorContext, progress: (step: string) => void): Promise<void>
  unprepare?(context: ConnectorContext): Promise<void>
}

export interface ConnectorAttachment<Attachment> {
  readonly value: Attachment
  readonly ended?: Promise<unknown>
  dispose(): Promise<void>
}

export interface ConnectorAttachmentSource<Attachment> {
  open(context: ConnectorContext): Promise<ConnectorAttachment<Attachment>>
}

export interface ConnectorEventKind {
  readonly kind: string
  readonly label: ConnectorText
}

export interface ConnectorEvent {
  readonly key: string
  readonly kind: string
  readonly occurredAt: number
  readonly summary: string
  readonly ref: ConnectorJson
  readonly own?: boolean
}

export interface ConnectorPoll {
  readonly events: readonly ConnectorEvent[]
  readonly cursor: ConnectorJson
  readonly gap?: string
}

export interface ConnectorEventSource<Access> {
  readonly kinds: readonly ConnectorEventKind[]
  readonly urgency: "immediate" | "batched"
  readonly intervalMs: number
  poll(
    source: { readonly connection: ConnectorConnection<Access>; readonly signal: AbortSignal },
    cursor: ConnectorJson | undefined,
  ): Promise<ConnectorPoll>
}

export interface ConnectorStreamRun<Up> extends ConnectorContext {
  readonly uplink: AsyncIterable<Up>
}

export interface ConnectorStreamDefinition<Up> {
  readonly name: string
  parse(item: unknown): Up
  open(stream: ConnectorStreamRun<Up>): AsyncIterable<ConnectorJson>
}

export type ConnectorStream = ConnectorStreamDefinition<unknown>

export function connectorStream<Up>(stream: ConnectorStreamDefinition<Up>): ConnectorStream {
  return stream as ConnectorStream
}

export interface ConnectorPanel {
  readonly title: ConnectorText
  readonly icon: ConnectorIcon
  readonly presentation: "side" | "popover"
  readonly streams: readonly ConnectorStream[]
}

export interface ConnectorStatus {
  readonly text: ConnectorText
  readonly tone: "neutral" | "busy" | "warning"
}

export interface ConnectorStatusSource {
  read(target: TargetRef): ConnectorStatus | undefined
  subscribe(listener: (target: TargetRef) => void): Disposer
}

export interface ConnectorDefinition<Access = unknown, Attachment = undefined> {
  readonly id: string
  readonly name: ConnectorText
  readonly description: ConnectorText
  readonly icon: ConnectorIcon
  readonly settings?: readonly ConnectorSettingField[]
  readonly accounts?: ConnectorAccountRule
  readonly requires?: ConnectorRequirements
  readonly sessions?: Readonly<Record<string, string>>
  readonly tools: readonly ConnectorTool<Access, Attachment>[]
  readonly preparation?: ConnectorPreparation
  readonly attachment?: ConnectorAttachmentSource<Attachment>
  readonly events?: ConnectorEventSource<Access>
  readonly panel?: ConnectorPanel
  readonly status?: ConnectorStatusSource
}

export type AnyConnectorDefinition = ConnectorDefinition<unknown, unknown>

export function defineConnector<Access = unknown, Attachment = undefined>(
  definition: ConnectorDefinition<Access, Attachment>,
): AnyConnectorDefinition {
  return definition
}
