import {
  type ConnectorSettingField,
  type ConnectorSettingValue,
  type ConnectorSettingValues,
  type PicksSettingField,
  SETTING_PICK_MODES,
  type SettingPick,
  type SettingPickMode,
} from "../contract"

export const MAX_SETTING_TEXT_LENGTH = 4096
export const MAX_SETTING_CHOICES = 64
export const MAX_SETTING_NOTE_LENGTH = 400
export const MAX_SETTING_PICKS = 500
export const MAX_PICK_ID_LENGTH = 512
export const MAX_PICK_NAME_LENGTH = 200

const SETTING_KEY = /^[a-z][a-zA-Z0-9]*$/
const AGENT_CHANGES = ["free", "approve", "never"] as const

export type SettingIssue =
  | { readonly kind: "type" }
  | { readonly kind: "choice" }
  | { readonly kind: "range"; readonly min: number; readonly max: number }
  | { readonly kind: "length"; readonly max: number }
  | { readonly kind: "format" }
  | { readonly kind: "count"; readonly max: number }

export type SettingCheck =
  | { readonly ok: true; readonly value: ConnectorSettingValue }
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

const PICKS_KEYS = ["mode", "level", "picks"]
const PICK_KEYS = ["id", "level", "name"]

function recordWithOnly(
  value: unknown,
  keys: readonly string[],
): { readonly [key: string]: unknown } | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  return Object.keys(value).every((key) => keys.includes(key))
    ? (value as { readonly [key: string]: unknown })
    : undefined
}

function checkPicks(field: PicksSettingField, value: unknown): SettingCheck {
  const refused = (issue: SettingIssue): SettingCheck => ({ ok: false, issue })
  const isLevel = (level: unknown): level is string =>
    field.levels.some((known) => known.value === level)
  const given = recordWithOnly(value, PICKS_KEYS)
  if (
    given === undefined ||
    !(SETTING_PICK_MODES as readonly unknown[]).includes(given.mode) ||
    !Array.isArray(given.picks)
  ) {
    return refused({ kind: "type" })
  }
  if (!isLevel(given.level)) return refused({ kind: "choice" })
  if (given.picks.length > field.maxPicks) return refused({ kind: "count", max: field.maxPicks })
  const pattern = wholeMatch(field.idPattern)
  const picks: SettingPick[] = []
  const ids = new Set<string>()
  for (const item of given.picks) {
    const pick = recordWithOnly(item, PICK_KEYS)
    if (pick === undefined || typeof pick.id !== "string") return refused({ kind: "type" })
    if (pick.name !== undefined && typeof pick.name !== "string") return refused({ kind: "type" })
    if (!isLevel(pick.level)) return refused({ kind: "choice" })
    if (pick.id.length > MAX_PICK_ID_LENGTH || !pattern.test(pick.id) || ids.has(pick.id)) {
      return refused({ kind: "format" })
    }
    ids.add(pick.id)
    const name = pick.name?.trim().slice(0, MAX_PICK_NAME_LENGTH) ?? ""
    picks.push({ id: pick.id, level: pick.level, ...(name === "" ? {} : { name }) })
  }
  return { ok: true, value: { mode: given.mode as SettingPickMode, level: given.level, picks } }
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
    case "picks":
      return checkPicks(field, value)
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
    case "picks":
      if (issue.kind === "count") return `${field.key} can have at most ${issue.max} picks`
      if (issue.kind === "choice") return `${field.key} has an unknown level`
      if (issue.kind === "format") return `${field.key} has an invalid or repeated id`
      return `${field.key} must be a mode, a level and a list of picks`
  }
}

function picksFieldProblem(field: PicksSettingField, what: string): string | undefined {
  if ((field.agent.change as string) !== "never") return `${what}: agent.change must be never`
  if (
    !Array.isArray(field.levels) ||
    field.levels.length === 0 ||
    field.levels.length > MAX_SETTING_CHOICES
  ) {
    return `${what}: levels must list 1 to ${MAX_SETTING_CHOICES} values`
  }
  const levels = new Set<string>()
  for (const level of field.levels) {
    if (typeof level.value !== "string" || level.value === "") {
      return `${what}: one of the levels has no value`
    }
    if (levels.has(level.value)) return `${what}: levels lists "${level.value}" twice`
    levels.add(level.value)
    const label = textProblem(level.label, `${what} level "${level.value}" label`)
    if (label !== undefined) return label
  }
  if (
    !Number.isSafeInteger(field.maxPicks) ||
    field.maxPicks < 1 ||
    field.maxPicks > MAX_SETTING_PICKS
  ) {
    return `${what}: maxPicks must be an integer from 1 to ${MAX_SETTING_PICKS}`
  }
  try {
    wholeMatch(field.idPattern)
  } catch (error) {
    return `${what}: idPattern is not a valid regular expression: ${String(error)}`
  }
  for (const key of ["all", "picked", "add", "search", "none", "missing"] as const) {
    const text = textProblem(field.texts?.[key], `${what} texts.${key}`)
    if (text !== undefined) return text
  }
  const checked = checkPicks(field, field.default)
  return checked.ok
    ? undefined
    : `${what}: default is invalid: ${settingIssueMessage(field, checked.issue)}`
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
    case "picks":
      return picksFieldProblem(field, what)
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
    if (
      field.onlyWhenPicked !== undefined &&
      !(fields as ConnectorSettingField[]).some(
        (other) => other.kind === "picks" && other.key === field.onlyWhenPicked,
      )
    ) {
      return `${what}: onlyWhenPicked must name a picks field`
    }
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
  const checkedValues: Record<string, ConnectorSettingValue> = {}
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
