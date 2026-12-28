import type {
  AnyConnectorDefinition,
  ConnectorEntryView,
  ConnectorSettingField,
  ConnectorSettingValues,
  EntryValues,
  EscalationRequest,
  Permission,
  TargetOverride,
  TargetView,
  ToolPermissionOverride,
} from "../contract"
import { effectivePermission, permissionProblem } from "./permissions"
import { checkSettingValues, defaultSettingValues, type SettingValuesCheck } from "./settings"

export type ValuesCheck =
  | { readonly ok: true; readonly values: EntryValues }
  | { readonly ok: false; readonly problem: string }

export type OverrideCheck =
  | { readonly ok: true; readonly value: TargetOverride }
  | { readonly ok: false; readonly problem: string }

function accountsProblem(accounts: unknown): string | undefined {
  if (!Array.isArray(accounts)) return "accounts must be a list of account ids"
  for (const account of accounts) {
    if (typeof account !== "string" || account === "") {
      return "an account id must be a non-empty string"
    }
  }
  return undefined
}

function settingsProblem(
  definition: AnyConnectorDefinition | undefined,
  settings: unknown,
):
  | { readonly ok: true; readonly value: ConnectorSettingValues }
  | { readonly ok: false; readonly problem: string } {
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) {
    return { ok: false, problem: "settings must be an object" }
  }
  if (definition === undefined) {
    if (Object.keys(settings).length > 0) {
      return { ok: false, problem: "settings cannot be checked without the connector definition" }
    }
    return { ok: true, value: {} }
  }
  const checked = checkSettingValues(definition.settings ?? [], settings)
  return checked.ok ? { ok: true, value: checked.values } : { ok: false, problem: checked.problem }
}

function toolNames(definition: AnyConnectorDefinition | undefined): Set<string> | undefined {
  return definition === undefined ? undefined : new Set(definition.tools.map((tool) => tool.name))
}

export function checkEntryValues(
  definition: AnyConnectorDefinition | undefined,
  values: EntryValues,
): ValuesCheck {
  if (typeof values !== "object" || values === null || Array.isArray(values)) {
    return { ok: false, problem: "entry values must be an object" }
  }
  const accounts = accountsProblem(values.accounts)
  if (accounts !== undefined) return { ok: false, problem: accounts }
  const settings = settingsProblem(definition, values.settings)
  if (!settings.ok) return settings
  const permissionsValue = values.permissions
  if (
    typeof permissionsValue !== "object" ||
    permissionsValue === null ||
    Array.isArray(permissionsValue)
  ) {
    return { ok: false, problem: "permissions must be an object" }
  }
  const names = toolNames(definition)
  const permissions: Record<string, Permission> = {}
  for (const [tool, permission] of Object.entries(permissionsValue)) {
    if (names === undefined) {
      return {
        ok: false,
        problem: "permissions cannot be checked without the connector definition",
      }
    }
    if (!names.has(tool)) return { ok: false, problem: `the connector has no tool "${tool}"` }
    const problem = permissionProblem(permission)
    if (problem !== undefined) return { ok: false, problem }
    permissions[tool] = permission as Permission
  }
  return {
    ok: true,
    values: {
      accounts: [...values.accounts],
      settings: settings.value,
      permissions,
    },
  }
}

function toolOverrideProblem(
  tool: string,
  value: unknown,
):
  | { readonly ok: true; readonly value: ToolPermissionOverride }
  | { readonly ok: false; readonly problem: string } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, problem: `the permission override for tool "${tool}" must be an object` }
  }
  const given = value as { readonly [key: string]: unknown }
  for (const key of Object.keys(given)) {
    if (key !== "permission" && key !== "accounts") {
      return { ok: false, problem: `"${key}" is not part of a tool permission override` }
    }
  }
  let permission: Permission | undefined
  let accountPermissions: Readonly<Record<string, Permission>> | undefined
  if (given.permission !== undefined) {
    const problem = permissionProblem(given.permission)
    if (problem !== undefined) return { ok: false, problem }
    permission = given.permission as Permission
  }
  if (given.accounts !== undefined) {
    const accounts = given.accounts
    if (typeof accounts !== "object" || accounts === null || Array.isArray(accounts)) {
      return { ok: false, problem: `the account permissions of tool "${tool}" must be an object` }
    }
    const checked: Record<string, Permission> = {}
    for (const [account, permission] of Object.entries(accounts)) {
      if (account === "") {
        return { ok: false, problem: `an account of tool "${tool}" is empty` }
      }
      const problem = permissionProblem(permission)
      if (problem !== undefined) return { ok: false, problem }
      checked[account] = permission as Permission
    }
    accountPermissions = checked
  }
  return {
    ok: true,
    value: {
      ...(permission === undefined ? {} : { permission }),
      ...(accountPermissions === undefined ? {} : { accounts: accountPermissions }),
    },
  }
}

export function checkOverride(
  definition: AnyConnectorDefinition | undefined,
  override: TargetOverride,
): OverrideCheck {
  if (typeof override !== "object" || override === null || Array.isArray(override)) {
    return { ok: false, problem: "the override must be an object" }
  }
  const given = override as { readonly [key: string]: unknown }
  for (const key of Object.keys(given)) {
    if (key !== "enabled" && key !== "accounts" && key !== "settings" && key !== "permissions") {
      return { ok: false, problem: `"${key}" is not part of an override` }
    }
  }
  let enabled: boolean | undefined
  let accounts: readonly string[] | undefined
  let settings: ConnectorSettingValues | undefined
  let permissions: Readonly<Record<string, ToolPermissionOverride>> | undefined
  if (given.enabled !== undefined) {
    if (typeof given.enabled !== "boolean") {
      return { ok: false, problem: "the override enabled must be true or false" }
    }
    enabled = given.enabled
  }
  if (given.accounts !== undefined) {
    const problem = accountsProblem(given.accounts)
    if (problem !== undefined) return { ok: false, problem }
    accounts = [...(given.accounts as readonly string[])]
  }
  if (given.settings !== undefined) {
    const checked = settingsProblem(definition, given.settings)
    if (!checked.ok) return checked
    settings = checked.value
  }
  if (given.permissions !== undefined) {
    const permissionsValue = given.permissions
    if (
      typeof permissionsValue !== "object" ||
      permissionsValue === null ||
      Array.isArray(permissionsValue)
    ) {
      return { ok: false, problem: "the override permissions must be an object" }
    }
    const names = toolNames(definition)
    const checkedPermissions: Record<string, ToolPermissionOverride> = {}
    for (const [tool, value] of Object.entries(permissionsValue)) {
      if (names === undefined) {
        return {
          ok: false,
          problem: "permissions cannot be checked without the connector definition",
        }
      }
      if (!names.has(tool)) return { ok: false, problem: `the connector has no tool "${tool}"` }
      const checked = toolOverrideProblem(tool, value)
      if (!checked.ok) return checked
      checkedPermissions[tool] = checked.value
    }
    permissions = checkedPermissions
  }
  return {
    ok: true,
    value: {
      ...(enabled === undefined ? {} : { enabled }),
      ...(accounts === undefined ? {} : { accounts }),
      ...(settings === undefined ? {} : { settings }),
      ...(permissions === undefined ? {} : { permissions }),
    },
  }
}

export interface EffectiveValuesArguments {
  readonly definition: AnyConnectorDefinition | undefined
  readonly base: EntryValues
  readonly override: TargetOverride | undefined
  readonly targetKind: string
  readonly entry: ConnectorEntryView
  readonly target: TargetView
  readonly escalate?: (request: EscalationRequest) => Permission
}

export function effectiveAccounts(
  base: EntryValues,
  override: TargetOverride | undefined,
): readonly string[] {
  return override?.accounts ?? base.accounts
}

export function defaultedSettingValues(
  fields: readonly ConnectorSettingField[] | undefined,
  values: ConnectorSettingValues,
): ConnectorSettingValues {
  return {
    ...(fields === undefined ? {} : defaultSettingValues(fields)),
    ...values,
  }
}

export function entrySettingValues(
  definition: AnyConnectorDefinition,
  base: EntryValues,
): SettingValuesCheck {
  const fields = definition.settings ?? []
  return checkSettingValues(fields, defaultedSettingValues(fields, base.settings))
}

export function effectiveValues(args: EffectiveValuesArguments): EntryValues {
  const { definition, base, override, targetKind, entry, target, escalate } = args
  const accounts = effectiveAccounts(base, override)
  const settings = {
    ...defaultedSettingValues(definition?.settings, base.settings),
    ...(override?.settings ?? {}),
  }
  const permissions: Record<string, Permission> = {}
  if (definition === undefined) {
    for (const [tool, permission] of Object.entries(base.permissions)) {
      permissions[tool] = permission
    }
    for (const [tool, toolOverride] of Object.entries(override?.permissions ?? {})) {
      if (toolOverride.permission !== undefined) permissions[tool] = toolOverride.permission
    }
    return { accounts: [...accounts], settings, permissions }
  }
  for (const tool of definition.tools) {
    permissions[tool.name] = effectivePermission({
      tool,
      targetKind,
      base,
      override,
      ...(escalate === undefined
        ? {}
        : {
            escalate: (request) =>
              escalate({
                target,
                entry,
                tool: request.tool,
                permission: request.permission,
              }),
          }),
    })
  }
  return { accounts: [...accounts], settings, permissions }
}
