import {
  type AnyConnectorDefinition,
  type CapabilityKey,
  CONNECTOR_ID,
  type ConnectorAccountRule,
  type ConnectorTool,
  DEFAULT_ASK_TTL_MS,
  DEFAULT_ASK_WAIT_MS,
  MAX_ASK_TTL_MS,
  MAX_ASK_WAIT_MS,
  MAX_RESULT_CHARS,
  PERMISSIONS,
  type ToolPermissionDefault,
} from "../contract"
import { settingsProblem } from "./settings"

export const TOOL_NAME = /^[a-z][a-z0-9_]*$/
export const MAX_TOOL_NAME = 64
export const RESERVED_TOOL_NAMES = ["accounts"] as const
const EXCLUSIVE_KEY = /^[a-z][a-z0-9_-]*$/
const PROVIDER_ID = /^[a-z][a-z0-9-]*$/
const ACCOUNT_ARGUMENT = "account"

export function connectorToolName(connectorId: string, tool: string): string {
  return `${connectorId}_${tool}`
}

export function connectorCapabilities(
  definition: AnyConnectorDefinition,
): readonly CapabilityKey[] {
  const keys = new Set<CapabilityKey>(definition.requires?.capabilities ?? [])
  for (const tool of definition.tools) {
    for (const key of tool.requires ?? []) keys.add(key)
  }
  return [...keys]
}

function textProblem(value: unknown, what: string): string | undefined {
  if (typeof value !== "object" || value === null) return `${what} is missing`
  const text = value as { readonly en?: unknown; readonly ja?: unknown }
  if (typeof text.en !== "string" || text.en.trim() === "") return `${what} has no English text`
  if (text.ja !== undefined && typeof text.ja !== "string") return `${what}.ja is not text`
  return undefined
}

function permissionValueProblem(value: unknown, what: string): string | undefined {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value)
    ? undefined
    : `${what} must be one of ${PERMISSIONS.join(", ")}`
}

function permissionDefaultProblem(permission: unknown, what: string): string | undefined {
  if (typeof permission !== "object" || permission === null || Array.isArray(permission)) {
    return `${what} must be an object`
  }
  const value = permission as Partial<ToolPermissionDefault>
  const problem = permissionValueProblem(value.default, `${what}.default`)
  if (problem !== undefined) return problem
  if (value.byTargetKind !== undefined) {
    if (
      typeof value.byTargetKind !== "object" ||
      value.byTargetKind === null ||
      Array.isArray(value.byTargetKind)
    ) {
      return `${what}.byTargetKind must be an object`
    }
    for (const [kind, allowed] of Object.entries(value.byTargetKind)) {
      if (!CONNECTOR_ID.test(kind))
        return `${what}.byTargetKind has an invalid target kind "${kind}"`
      const invalid = permissionValueProblem(allowed, `${what}.byTargetKind.${kind}`)
      if (invalid !== undefined) return invalid
    }
  }
  return undefined
}

function timingProblem(tool: ConnectorTool<unknown, unknown>, what: string): string | undefined {
  const ask = tool.ask
  if (ask === undefined) return undefined
  const waitMs = ask.waitMs ?? DEFAULT_ASK_WAIT_MS
  const ttlMs = ask.ttlMs ?? DEFAULT_ASK_TTL_MS
  if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > MAX_ASK_WAIT_MS) {
    return `${what}: ask.waitMs must be an integer from 0 to ${MAX_ASK_WAIT_MS}`
  }
  if (!Number.isSafeInteger(ttlMs) || ttlMs <= waitMs || ttlMs > MAX_ASK_TTL_MS) {
    return `${what}: ask.ttlMs must be an integer above ask.waitMs and at most ${MAX_ASK_TTL_MS}`
  }
  return undefined
}

function schemaProblem(tool: ConnectorTool<unknown, unknown>, what: string): string | undefined {
  const hasParameters = tool.parameters !== undefined
  const hasSchema = tool.inputSchema !== undefined
  if (hasParameters === hasSchema) {
    return `${what}: it needs exactly one of parameters and inputSchema`
  }
  if (hasParameters) {
    if (
      typeof tool.parameters !== "object" ||
      tool.parameters === null ||
      Array.isArray(tool.parameters)
    ) {
      return `${what}: parameters must be an object`
    }
    if (ACCOUNT_ARGUMENT in (tool.parameters as Record<string, unknown>)) {
      return `${what}: the tool declares "${ACCOUNT_ARGUMENT}", which the platform adds for connectors with accounts`
    }
    return undefined
  }
  const schema = tool.inputSchema as unknown
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) {
    return `${what}: inputSchema must be an object`
  }
  const properties = (schema as { readonly properties?: unknown }).properties
  if (
    typeof properties === "object" &&
    properties !== null &&
    ACCOUNT_ARGUMENT in (properties as Record<string, unknown>)
  ) {
    return `${what}: the tool declares "${ACCOUNT_ARGUMENT}", which the platform adds for connectors with accounts`
  }
  return undefined
}

function toolProblem(
  definitionId: string,
  tool: ConnectorTool<unknown, unknown>,
): string | undefined {
  if (typeof tool !== "object" || tool === null) return "has a tool that is not an object"
  if (typeof tool.name !== "string" || !TOOL_NAME.test(tool.name)) {
    return "a tool name must be lower-case letters, digits and _, starting with a letter"
  }
  const name = connectorToolName(definitionId, tool.name)
  if (name.length > MAX_TOOL_NAME) {
    return `tool name "${name}" is longer than ${MAX_TOOL_NAME} characters`
  }
  const what = `tool "${tool.name}"`
  if (typeof tool.description !== "string" || tool.description.trim() === "") {
    return `${what} has no description`
  }
  const permission = permissionDefaultProblem(tool.permission, `${what} permission`)
  if (permission !== undefined) return permission
  if (typeof tool.preview !== "function") return `${what} has no preview`
  if (typeof tool.execute !== "function") return `${what} has no execute`
  for (const hook of ["snapshot", "recheck"] as const) {
    if (tool[hook] !== undefined && typeof tool[hook] !== "function") {
      return `${what} has a ${hook} that is not a function`
    }
  }
  if (tool.requires !== undefined) {
    if (
      !Array.isArray(tool.requires) ||
      tool.requires.some((key) => typeof key !== "string" || key.trim() === "")
    ) {
      return `${what}: requires must be a list of capability keys`
    }
  }
  if (
    tool.exclusive !== undefined &&
    (typeof tool.exclusive !== "string" || !EXCLUSIVE_KEY.test(tool.exclusive))
  ) {
    return `${what} has an exclusive key that is not lower-case letters, digits, _ and -`
  }
  if (tool.readOnly !== undefined && typeof tool.readOnly !== "boolean") {
    return `${what} has a readOnly that is not true or false`
  }
  if (
    tool.maxResultChars !== undefined &&
    (!Number.isSafeInteger(tool.maxResultChars) ||
      tool.maxResultChars < 1 ||
      tool.maxResultChars > MAX_RESULT_CHARS)
  ) {
    return `${what} has maxResultChars that is not an integer from 1 to ${MAX_RESULT_CHARS}`
  }
  const timing = timingProblem(tool, what)
  if (timing !== undefined) return timing
  return schemaProblem(tool, what)
}

export function accountRuleProblem(rule: unknown): string | undefined {
  if (rule === undefined) return undefined
  if (typeof rule !== "object" || rule === null || Array.isArray(rule)) {
    return "accounts must be an account rule"
  }
  const value = rule as Partial<ConnectorAccountRule>
  if (
    value.kind !== "oauth" &&
    value.kind !== "managed" &&
    value.kind !== "credential" &&
    value.kind !== "secret"
  ) {
    return "accounts.kind must be oauth, managed, credential or secret"
  }
  if (typeof value.provider !== "string" || !PROVIDER_ID.test(value.provider)) {
    return "accounts.provider must be a provider id"
  }
  if (value.kind === "oauth") {
    if (
      !Array.isArray(value.scopes) ||
      value.scopes.length === 0 ||
      value.scopes.some((scope) => typeof scope !== "string" || scope.trim() === "")
    ) {
      return "accounts.scopes must be a non-empty list of scopes"
    }
  } else if ("scopes" in value) {
    return `accounts of kind ${value.kind} have no scopes`
  }
  return undefined
}

export function definitionProblem(definition: AnyConnectorDefinition): string | undefined {
  if (typeof definition !== "object" || definition === null) {
    return "the connector definition is not an object"
  }
  if (typeof definition.id !== "string" || !CONNECTOR_ID.test(definition.id)) {
    return "the connector id must be lower-case letters, digits and _, starting with a letter, at most 32 characters"
  }
  const what = `connector "${definition.id}"`
  if (!Array.isArray(definition.tools)) return `${what} must list its tools`
  const names = new Set<string>()
  for (const tool of definition.tools) {
    if (typeof tool !== "object" || tool === null) return `${what} has a tool that is not an object`
    if (typeof tool.name !== "string" || !TOOL_NAME.test(tool.name)) {
      return `${what}: a tool name must be lower-case letters, digits and _, starting with a letter`
    }
    if (names.has(tool.name)) return `${what}: tool "${tool.name}" is declared twice`
    if ((RESERVED_TOOL_NAMES as readonly string[]).includes(tool.name)) {
      return `${what}: tool "${tool.name}" is reserved by the connector platform`
    }
    const problem = toolProblem(definition.id, tool)
    if (problem !== undefined) return `${what}: ${problem}`
    names.add(tool.name)
  }
  if (definition.settings !== undefined) {
    const settings = settingsProblem(definition.settings)
    if (settings !== undefined) return `${what}: ${settings}`
  }
  for (const key of Object.keys(definition.settingChoices ?? {})) {
    if (!definition.settings?.some((field) => field.key === key && field.kind === "picks")) {
      return `${what}: settingChoices.${key} has no picks setting`
    }
  }
  if (definition.settingChoices !== undefined && definition.accounts === undefined) {
    return `${what}: settingChoices needs accounts`
  }
  const accounts = accountRuleProblem(definition.accounts)
  if (accounts !== undefined) return `${what}: ${accounts}`
  const requires = definition.requires
  if (requires !== undefined) {
    if (requires.connectors !== undefined) {
      if (
        !Array.isArray(requires.connectors) ||
        requires.connectors.some((id) => typeof id !== "string")
      ) {
        return `${what}: requires.connectors must be a list of connector ids`
      }
      if (requires.connectors.includes(definition.id)) return `${what} requires itself`
    }
    if (requires.capabilities !== undefined) {
      if (
        !Array.isArray(requires.capabilities) ||
        requires.capabilities.some((key) => typeof key !== "string" || key.trim() === "")
      ) {
        return `${what}: requires.capabilities must be a list of capability keys`
      }
    }
    if (requires.targetKinds !== undefined) {
      if (
        !Array.isArray(requires.targetKinds) ||
        requires.targetKinds.some((kind) => typeof kind !== "string" || kind.trim() === "")
      ) {
        return `${what}: requires.targetKinds must be a list of target kinds`
      }
    }
  }
  if (definition.sessions !== undefined) {
    if (
      typeof definition.sessions !== "object" ||
      definition.sessions === null ||
      Array.isArray(definition.sessions)
    ) {
      return `${what}: sessions must be a map from target kind to session class`
    }
    for (const [kind, sessionClass] of Object.entries(definition.sessions)) {
      if (typeof sessionClass !== "string" || sessionClass.trim() === "") {
        return `${what}: sessions.${kind} must be a session class`
      }
    }
  }
  if (definition.name !== undefined) {
    const problem = textProblem(definition.name, `${what} name`)
    if (problem !== undefined) return problem
  }
  if (definition.description !== undefined) {
    const problem = textProblem(definition.description, `${what} description`)
    if (problem !== undefined) return problem
  }
  return undefined
}
