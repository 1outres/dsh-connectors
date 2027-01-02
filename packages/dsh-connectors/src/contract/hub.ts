import type { CapabilityKey } from "./capabilities"
import type { ConnectionAccounts } from "./connections"
import type {
  AnyConnectorDefinition,
  ConnectorEventKind,
  ConnectorEventSource,
  ConnectorIcon,
} from "./definition"
import type {
  ConnectorEntry,
  ConnectorEntryView,
  EntryValues,
  NewEntry,
  TargetOverride,
} from "./entries"
import type { ConnectorEventFeed } from "./events"
import type { ConnectorImports } from "./imports"
import type { ConnectorInquiries } from "./inquiries"
import type { ConnectorJson, ConnectorText, Disposer } from "./json"
import type { ConnectorPanels } from "./panels"
import type { Permission } from "./permissions"
import type { ConnectionProvider } from "./providers"
import type { ConnectorConsents, ConnectorReadinessView } from "./readiness"
import type { ConnectorSettingField } from "./settings"
import type { AnyConnectorSource, SourceHandle } from "./sources"
import type { ApprovedRun, TargetSurfaceView } from "./surface"
import type { ApprovalToken, TargetKind, TargetRef, TargetView } from "./targets"
import type { ToolOutcome } from "./tools"

export const CONTRACT_VERSION = "0.4.0"

export const HUB_SERVICE = "connectorHub"

export type EntryBlock =
  | { readonly kind: "source-missing"; readonly source: string }
  | {
      readonly kind: "build-problem"
      readonly problem: ConnectorText
      readonly unfinished?: true
    }
  | { readonly kind: "target-kind"; readonly allowed: readonly string[] }
  | { readonly kind: "capabilities"; readonly missing: readonly CapabilityKey[] }
  | { readonly kind: "requirements-missing"; readonly connectors: readonly string[] }
  | { readonly kind: "requirements-off"; readonly connectors: readonly string[] }
  | { readonly kind: "session-class"; readonly sessionClass: string }
  | { readonly kind: "admission"; readonly reason: ConnectorText }
  | { readonly kind: "conflict"; readonly entries: readonly string[] }

export interface ResolvedSwitch {
  readonly on: boolean
  readonly overridden: boolean
}

export interface ResolvedTool {
  readonly name: string
  readonly description: string
  readonly readOnly: boolean
  readonly requires: readonly CapabilityKey[]
  readonly permission: Permission
}

export interface ResolvedDetails {
  readonly settings: readonly ConnectorSettingField[]
  readonly tools: readonly ResolvedTool[]
}

export interface ResolvedEvents {
  readonly urgency: ConnectorEventSource<unknown>["urgency"]
  readonly kinds: readonly ConnectorEventKind[]
}

export interface ResolvedEntry {
  readonly entry: ConnectorEntryView
  readonly name?: ConnectorText
  readonly events?: ResolvedEvents
  readonly details?: ResolvedDetails
  readonly switch: ResolvedSwitch
  readonly blocks: readonly EntryBlock[]
  readonly active: boolean
  readonly values: EntryValues
}

export interface ResolvedTarget {
  readonly target: TargetView
  readonly entries: readonly ResolvedEntry[]
}

export type EntryRefusal =
  | { readonly kind: "source-missing"; readonly source: string }
  | { readonly kind: "invalid-input"; readonly problem: ConnectorText }
  | { readonly kind: "invalid-values"; readonly problem: ConnectorText }
  | { readonly kind: "scope"; readonly reason: ConnectorText }
  | {
      readonly kind: "duplicate"
      readonly connector: string
      readonly targets: readonly TargetRef[]
    }
  | { readonly kind: "not-found"; readonly entry: string }

export type SwitchRefusal =
  | { readonly kind: "not-found"; readonly entry: string }
  | { readonly kind: "not-visible"; readonly entry: string }
  | { readonly kind: "invalid-values"; readonly problem: ConnectorText }
  | { readonly kind: "blocked"; readonly blocks: readonly EntryBlock[] }
  | { readonly kind: "required"; readonly connectors: readonly string[] }

export type EntryChange =
  | { readonly ok: true; readonly entry: ConnectorEntry }
  | { readonly ok: false; readonly refusal: EntryRefusal }

export type OverrideChange =
  | { readonly ok: true; readonly override: TargetOverride | undefined }
  | { readonly ok: false; readonly refusal: SwitchRefusal }

export interface ConnectorEntries {
  list(): readonly ConnectorEntry[]
  get(entryId: string): ConnectorEntry | undefined
  add(entry: NewEntry): Promise<EntryChange>
  remove(entryId: string): Promise<void>
  setInput(entryId: string, input: ConnectorJson): Promise<EntryChange>
  setBase(entryId: string, base: EntryValues): Promise<EntryChange>
  setInitially(entryId: string, initially: Readonly<Record<string, boolean>>): Promise<EntryChange>
  override(target: TargetRef, entryId: string): TargetOverride | undefined
  setOverride(
    target: TargetRef,
    entryId: string,
    override: TargetOverride | undefined,
  ): Promise<OverrideChange>
  resolve(target: TargetRef): ResolvedTarget
  subscribe(listener: () => void): Disposer
}

export interface CatalogItem {
  readonly id: string
  readonly name: ConnectorText
  readonly description: ConnectorText
  readonly icon: ConnectorIcon
  readonly capabilities: readonly CapabilityKey[]
}

export interface SourceItem {
  readonly id: string
  readonly label: ConnectorText
  readonly description: ConnectorText
  readonly icon: ConnectorIcon
}

export interface TargetKindHandle {
  changed(): void
  removed(target: TargetRef): Promise<void>
  surface(target: TargetRef): TargetSurfaceView
  runApproved(run: ApprovedRun): Promise<ToolOutcome>
  withdraw(token: ApprovalToken): Promise<void>
  dispose: Disposer
}

export interface ConnectorHub {
  readonly contract: string
  registerConnector(definition: AnyConnectorDefinition): Disposer
  registerProvider(provider: ConnectionProvider): Disposer
  registerSource(source: AnyConnectorSource): SourceHandle
  registerTargetKind(kind: TargetKind): TargetKindHandle
  catalog(): readonly CatalogItem[]
  sources(): readonly SourceItem[]
  targets(): readonly TargetView[]
  readonly entries: ConnectorEntries
  readonly imports: ConnectorImports
  readonly accounts: ConnectionAccounts
  readonly readiness: ConnectorReadinessView
  readonly consents: ConnectorConsents
  readonly events: ConnectorEventFeed
  readonly inquiries: ConnectorInquiries
  readonly panels: ConnectorPanels
}
