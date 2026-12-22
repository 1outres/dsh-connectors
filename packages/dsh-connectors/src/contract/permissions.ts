export const PERMISSIONS = ["allow", "ask", "disallow"] as const

export type Permission = (typeof PERMISSIONS)[number]

export interface ToolPermissionDefault {
  readonly default: Permission
  readonly byTargetKind?: Readonly<Record<string, Permission>>
}
