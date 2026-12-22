import type { ConnectorJson } from "./json"
import type { Permission } from "./permissions"
import type { ConnectorSettingValues } from "./settings"
import type { TargetRef } from "./targets"

export type ConnectorScope =
  { readonly kind: "global" } | { readonly kind: "target"; readonly target: TargetRef }

export interface EntrySource {
  readonly id: string
  readonly input: ConnectorJson
}

export interface EntryValues {
  readonly accounts: readonly string[]
  readonly settings: ConnectorSettingValues
  readonly permissions: Readonly<Record<string, Permission>>
}

export interface ConnectorEntry {
  readonly id: string
  readonly source: EntrySource
  readonly scope: ConnectorScope
  readonly base: EntryValues
  readonly initially: Readonly<Record<string, boolean>>
  readonly createdAt: number
}

export interface ConnectorEntryView {
  readonly id: string
  readonly source: string
  readonly connector?: string
  readonly scope: ConnectorScope
}

export interface ToolPermissionOverride {
  readonly permission?: Permission
  readonly accounts?: Readonly<Record<string, Permission>>
}

export interface TargetOverride {
  readonly enabled?: boolean
  readonly accounts?: readonly string[]
  readonly settings?: ConnectorSettingValues
  readonly permissions?: Readonly<Record<string, ToolPermissionOverride>>
}

export interface NewEntry {
  readonly source: EntrySource
  readonly scope: ConnectorScope
  readonly base: EntryValues
  readonly initially?: Readonly<Record<string, boolean>>
}
