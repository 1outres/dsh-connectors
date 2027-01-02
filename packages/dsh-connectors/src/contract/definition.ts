import type { CapabilityKey } from "./capabilities"
import type { ConnectorAccountRule, ConnectorConnection } from "./connections"
import type { ConnectorJson, ConnectorText, Disposer } from "./json"
import type { ConnectorSettingField, ConnectorSettingValues, SettingChoices } from "./settings"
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
  inScope?(event: ConnectorEvent, settings: ConnectorSettingValues): boolean
  poll(
    source: {
      readonly connection: ConnectorConnection<Access>
      readonly signal: AbortSignal
      readonly settings: ConnectorSettingValues
    },
    cursor: ConnectorJson | undefined,
  ): Promise<ConnectorPoll>
}

export interface ConnectorSettingChoiceSource<Access> {
  load(source: {
    readonly connection: ConnectorConnection<Access>
    readonly signal: AbortSignal
  }): Promise<SettingChoices>
}

export interface ConnectorStreamRun<Up, Attachment = unknown> extends ConnectorContext {
  readonly uplink: AsyncIterable<Up>
  readonly attachment: Attachment
}

export interface ConnectorStreamDefinition<Up, Attachment = unknown> {
  readonly name: string
  parse(item: unknown): Up
  open(stream: ConnectorStreamRun<Up, Attachment>): AsyncIterable<ConnectorJson>
}

export type ConnectorStream<Attachment = unknown> = ConnectorStreamDefinition<unknown, Attachment>

export function connectorStream<Up, Attachment = unknown>(
  stream: ConnectorStreamDefinition<Up, Attachment>,
): ConnectorStream<Attachment> {
  return stream as ConnectorStream<Attachment>
}

export interface ConnectorPanel<Attachment = unknown> {
  readonly title: ConnectorText
  readonly icon: ConnectorIcon
  readonly presentation: "side" | "popover"
  readonly streams: readonly ConnectorStream<Attachment>[]
}

export interface ConnectorStatus {
  readonly text: ConnectorText
  readonly tone: "neutral" | "busy" | "warning"
  readonly request?: { readonly id: string; readonly reason: string; readonly since: number }
  readonly operatedBy?: "person"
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
  readonly settingChoices?: Readonly<Record<string, ConnectorSettingChoiceSource<Access>>>
  upgradeSettings?(
    settings: ConnectorSettingValues,
    base?: ConnectorSettingValues,
  ): ConnectorSettingValues
  readonly accounts?: ConnectorAccountRule
  readonly requires?: ConnectorRequirements
  readonly sessions?: Readonly<Record<string, string>>
  readonly tools: readonly ConnectorTool<Access, Attachment>[]
  readonly preparation?: ConnectorPreparation
  readonly attachment?: ConnectorAttachmentSource<Attachment>
  readonly events?: ConnectorEventSource<Access>
  readonly panel?: ConnectorPanel<Attachment>
  readonly status?: ConnectorStatusSource
}

export type AnyConnectorDefinition = ConnectorDefinition<unknown, unknown>

export function defineConnector<Access = unknown, Attachment = undefined>(
  definition: ConnectorDefinition<Access, Attachment>,
): AnyConnectorDefinition {
  return definition
}
