import type {
  ConnectorSettingField,
  ConnectorSettingValue,
  ConnectorSettingValues,
} from "../../contract"
import { checkSetting, type SettingCheck } from "../../shared/settings"

const INTEGER = /^-?\d+$/

export function typedSetting(field: ConnectorSettingField, text: string): SettingCheck {
  if (field.kind === "integer") {
    const trimmed = text.trim()
    return INTEGER.test(trimmed)
      ? checkSetting(field, Number(trimmed))
      : { ok: false, issue: { kind: "type" } }
  }
  return checkSetting(field, text)
}

export function settingText(value: ConnectorSettingValue | undefined): string {
  return value === undefined || typeof value === "object" ? "" : String(value)
}

export function settingShown(
  field: ConnectorSettingField,
  values: ConnectorSettingValues,
): boolean {
  if (field.onlyWhenPicked === undefined) return true
  const picks = values[field.onlyWhenPicked]
  return typeof picks === "object" && picks.mode === "picked"
}
