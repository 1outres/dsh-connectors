import {
  type EntryValues,
  PERMISSIONS,
  type Permission,
  type TargetOverride,
  type ToolPermissionDefault,
} from "../contract"

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value)
}

export function permissionProblem(value: unknown): string | undefined {
  return isPermission(value)
    ? undefined
    : `permission ${JSON.stringify(value)} is not one of ${PERMISSIONS.join(", ")}`
}

export function strongerPermission(current: Permission, next: Permission): Permission {
  const rank = (permission: Permission) => PERMISSIONS.indexOf(permission)
  return rank(next) > rank(current) ? next : current
}

export interface PermissionEscalation {
  readonly tool: string
  readonly permission: Permission
}

export interface PermissionQuery {
  readonly tool: {
    readonly name: string
    readonly permission: ToolPermissionDefault
  }
  readonly targetKind: string
  readonly account?: string
  readonly base: EntryValues
  readonly override?: TargetOverride
  readonly escalate?: (request: PermissionEscalation) => Permission
}

export function effectivePermission(query: PermissionQuery): Permission {
  const { tool, targetKind, account, base, override } = query
  const toolOverride = override?.permissions?.[tool.name]
  const chosen =
    (account === undefined ? undefined : toolOverride?.accounts?.[account]) ??
    toolOverride?.permission ??
    base.permissions[tool.name] ??
    tool.permission.byTargetKind?.[targetKind] ??
    tool.permission.default
  if (query.escalate === undefined) return chosen
  const escalated = query.escalate({ tool: tool.name, permission: chosen })
  return strongerPermission(chosen, escalated)
}
