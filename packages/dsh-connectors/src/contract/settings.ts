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

export type ConnectorSettingField =
  ToggleSettingField | ChoiceSettingField | IntegerSettingField | TextSettingField

export type ConnectorSettingValues = Readonly<Record<string, string | number | boolean>>
