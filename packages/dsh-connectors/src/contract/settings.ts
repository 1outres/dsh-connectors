import type { ConnectorText } from "./json"

export const SETTING_CHANGE_RULES = ["free", "approve", "never"] as const

export type SettingChangeRule = (typeof SETTING_CHANGE_RULES)[number]

export interface SettingAgentRule {
  readonly note: string
  readonly change: SettingChangeRule
}

interface SettingFieldBase<K extends string> {
  readonly key: K
  readonly label: ConnectorText
  readonly description?: ConnectorText
  readonly agent: SettingAgentRule
  readonly onlyWhenPicked?: string
}

export interface ToggleSettingField<K extends string = string> extends SettingFieldBase<K> {
  readonly kind: "toggle"
  readonly default: boolean
}

export interface ChoiceSettingField<K extends string = string> extends SettingFieldBase<K> {
  readonly kind: "choice"
  readonly options: readonly { readonly value: string; readonly label: ConnectorText }[]
  readonly default: string
}

export interface IntegerSettingField<K extends string = string> extends SettingFieldBase<K> {
  readonly kind: "integer"
  readonly min: number
  readonly max: number
  readonly default: number
}

export interface TextSettingField<K extends string = string> extends SettingFieldBase<K> {
  readonly kind: "text"
  readonly maxLength: number
  readonly pattern?: string
  readonly default: string
}

export const SETTING_PICK_MODES = ["all", "picked"] as const

export type SettingPickMode = (typeof SETTING_PICK_MODES)[number]

export type SettingPick = {
  readonly id: string
  readonly level: string
  readonly name?: string
}

export type SettingPicks = {
  readonly mode: SettingPickMode
  readonly level: string
  readonly picks: readonly SettingPick[]
}

export interface PicksSettingTexts {
  readonly all: ConnectorText
  readonly picked: ConnectorText
  readonly add: ConnectorText
  readonly search: ConnectorText
  readonly none: ConnectorText
  readonly missing: ConnectorText
}

export interface PicksSettingField<K extends string = string> extends SettingFieldBase<K> {
  readonly kind: "picks"
  readonly agent: SettingAgentRule & { readonly change: "never" }
  readonly levels: readonly { readonly value: string; readonly label: ConnectorText }[]
  readonly idPattern: string
  readonly maxPicks: number
  readonly texts: PicksSettingTexts
  readonly default: SettingPicks
}

export type ConnectorSettingField =
  | ToggleSettingField
  | ChoiceSettingField
  | IntegerSettingField
  | TextSettingField
  | PicksSettingField

export type ConnectorSettingValue = string | number | boolean | SettingPicks

export type ConnectorSettingValues = Readonly<Record<string, ConnectorSettingValue>>

export interface SettingChoiceGroup {
  readonly id: string
  readonly label: ConnectorText
}

export interface SettingChoice {
  readonly id: string
  readonly name: string
  readonly groups: readonly string[]
  readonly detail?: ConnectorText
  readonly keywords?: readonly string[]
  readonly warning?: ConnectorText
}

export interface SettingChoices {
  readonly groups: readonly SettingChoiceGroup[]
  readonly choices: readonly SettingChoice[]
}
