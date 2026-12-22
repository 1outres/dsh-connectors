import type { ConnectorSettingField, ConnectorSettingValues } from "../contract"

export const MAX_SETTING_TEXT_LENGTH = 4096
export const MAX_SETTING_CHOICES = 64
export const MAX_SETTING_NOTE_LENGTH = 400

const SETTING_KEY = /^[a-z][a-zA-Z0-9]*$/
const AGENT_CHANGES = ["free", "approve", "never"] as const

export type SettingIssue =
  | { readonly kind: "type" }
  | { readonly kind: "choice" }
  | { readonly kind: "range"; readonly min: number; readonly max: number }
  | { readonly kind: "length"; readonly max: number }
  | { readonly kind: "format" }

export type SettingCheck =
  | { readonly ok: true; readonly value: string | number | boolean }
  | { readonly ok: false; readonly issue: SettingIssue }

export type SettingValuesCheck =
  | { readonly ok: true; readonly values: ConnectorSettingValues }
  | { readonly ok: false; readonly problem: string }

function wholeMatch(pattern: string): RegExp {
  return new RegExp(`^(?:${pattern})$`, "u")
}

function textProblem(text: unknown, what: string): string | undefined {
  if (typeof text !== "object" || text === null) return `${what} is missing`
  const value = text as { readonly en?: unknown; readonly ja?: unknown }
  if (typeof value.en !== "string" || value.en.trim() === "") return `${what} has no English text`
  if (value.ja !== undefined && typeof value.ja !== "string") return `${what}.ja is not text`
  return undefined
}

export function agentProblem(agent: unknown): string | undefined {
  if (typeof agent !== "object" || agent === null) return "agent is missing"
  const value = agent as { readonly note?: unknown; readonly change?: unknown }
  if (typeof value.note !== "string" || value.note.trim() === "") return "agent.note is empty"
  if (value.note.length > MAX_SETTING_NOTE_LENGTH) {
    return `agent.note is longer than ${MAX_SETTING_NOTE_LENGTH}`
  }
  return (AGENT_CHANGES as readonly unknown[]).includes(value.change)
    ? undefined
    : `agent.change must be one of ${AGENT_CHANGES.join(", ")}`
}

export function checkSetting(field: ConnectorSettingField, value: unknown): SettingCheck {
  switch (field.kind) {
    case "toggle":
      return typeof value === "boolean"
        ? { ok: true, value }
        : { ok: false, issue: { kind: "type" } }
    case "choice":
      if (typeof value !== "string") return { ok: false, issue: { kind: "type" } }
      return field.options.some((option) => option.value === value)
        ? { ok: true, value }
        : { ok: false, issue: { kind: "choice" } }
    case "integer":
      if (typeof value !== "number") return { ok: false, issue: { kind: "type" } }
      return Number.isSafeInteger(value) && value >= field.min && value <= field.max
        ? { ok: true, value }
        : { ok: false, issue: { kind: "range", min: field.min, max: field.max } }
    case "text": {
      if (typeof value !== "string") return { ok: false, issue: { kind: "type" } }
      const trimmed = value.trim()
      if (trimmed.length > field.maxLength) {
        return { ok: false, issue: { kind: "length", max: field.maxLength } }
      }
      if (
        trimmed !== "" &&
        field.pattern !== undefined &&
        !wholeMatch(field.pattern).test(trimmed)
      ) {
        return { ok: false, issue: { kind: "format" } }
      }
      return { ok: true, value: trimmed }
    }
  }
}

export function settingIssueMessage(field: ConnectorSettingField, issue: SettingIssue): string {
  switch (field.kind) {
    case "toggle":
      return `${field.key} must be true or false`
    case "choice":
      return `${field.key} must be one of ${field.options.map((option) => option.value).join(", ")}`
    case "integer":
      return `${field.key} must be an integer from ${field.min} to ${field.max}`
    case "text":
      if (issue.kind === "length") return `${field.key} is longer than ${field.maxLength}`
      if (issue.kind === "format") return `${field.key} has an invalid format`
      return `${field.key} must be text`
  }
}

function fieldProblem(field: ConnectorSettingField, what: string): string | undefined {
  switch (field.kind) {
    case "toggle":
      return typeof field.default === "boolean"
        ? undefined
        : `${what}: default must be true or false`
    case "choice": {
      if (
        !Array.isArray(field.options) ||
        field.options.length === 0 ||
        field.options.length > MAX_SETTING_CHOICES
      ) {
        return `${what}: options must list 1 to ${MAX_SETTING_CHOICES} values`
      }
      const values = new Set<string>()
      for (const option of field.options) {
        if (typeof option.value !== "string" || option.value === "") {
          return `${what}: an option has no value`
        }
        if (values.has(option.value)) return `${what}: option "${option.value}" is listed twice`
        values.add(option.value)
        const label = textProblem(option.label, `${what} option "${option.value}" label`)
        if (label !== undefined) return label
      }
      return values.has(field.default) ? undefined : `${what}: default is not one of its options`
    }
    case "integer":
      if (
        !Number.isSafeInteger(field.min) ||
        !Number.isSafeInteger(field.max) ||
        field.min > field.max
      ) {
        return `${what}: min and max must be integers with min <= max`
      }
      return Number.isSafeInteger(field.default) &&
        field.default >= field.min &&
        field.default <= field.max
        ? undefined
        : `${what}: default must be an integer from min to max`
    case "text": {
      if (
        !Number.isSafeInteger(field.maxLength) ||
        field.maxLength < 1 ||
        field.maxLength > MAX_SETTING_TEXT_LENGTH
      ) {
        return `${what}: maxLength must be an integer from 1 to ${MAX_SETTING_TEXT_LENGTH}`
      }
      if (field.pattern !== undefined) {
        try {
          wholeMatch(field.pattern)
        } catch (error) {
          return `${what}: pattern is not a valid regular expression: ${String(error)}`
        }
      }
      const checked = checkSetting(field, field.default)
      return checked.ok
        ? undefined
        : `${what}: default is invalid: ${settingIssueMessage(field, checked.issue)}`
    }
    default:
      return `${what} has an unknown kind`
  }
}

export function settingsProblem(fields: unknown): string | undefined {
  if (!Array.isArray(fields)) return "settings must be a list of fields"
  const keys = new Set<string>()
  for (const field of fields as ConnectorSettingField[]) {
    if (typeof field !== "object" || field === null) return "a settings field is not an object"
    const what = `settings field "${String(field.key)}"`
    if (typeof field.key !== "string" || !SETTING_KEY.test(field.key)) {
      return `${what}: the key must be camelCase letters and digits, starting with a lower-case letter`
    }
    if (keys.has(field.key)) return `${what} is declared twice`
    keys.add(field.key)
    const label = textProblem(field.label, `${what} label`)
    if (label !== undefined) return label
    if (field.description !== undefined) {
      const description = textProblem(field.description, `${what} description`)
      if (description !== undefined) return description
    }
    const agent = agentProblem(field.agent)
    if (agent !== undefined) return `${what}: ${agent}`
    const problem = fieldProblem(field, what)
    if (problem !== undefined) return problem
  }
  return undefined
}

export function defaultSettingValues(
  fields: readonly ConnectorSettingField[],
): ConnectorSettingValues {
  return Object.fromEntries(fields.map((field) => [field.key, field.default]))
}

export function checkSettingValues(
  fields: readonly ConnectorSettingField[],
  values: unknown,
): SettingValuesCheck {
  if (typeof values !== "object" || values === null || Array.isArray(values)) {
    return { ok: false, problem: "settings must be an object" }
  }
  const checkedValues: Record<string, string | number | boolean> = {}
  for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
    const field = fields.find((candidate) => candidate.key === key)
    if (field === undefined) {
      return { ok: false, problem: `setting "${key}" is not defined` }
    }
    const checked = checkSetting(field, value)
    if (!checked.ok) return { ok: false, problem: settingIssueMessage(field, checked.issue) }
    checkedValues[key] = checked.value
  }
  return { ok: true, values: checkedValues }
}
