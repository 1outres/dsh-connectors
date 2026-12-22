import type { ConnectorSettingField } from "../../contract"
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

export function settingText(value: string | number | boolean | undefined): string {
  return value === undefined ? "" : String(value)
}
