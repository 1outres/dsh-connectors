import type {
  ConnectorEntry,
  ConnectorText,
  EntryValues,
  Permission,
  TargetOverride,
  TargetRef,
  ToolPermissionOverride,
} from "../contract"
import { isVisible, sameTarget } from "./entries"
import type { EntryEdit, PageSubject } from "./hub-views"

export type EditPlan =
  | { readonly kind: "base"; readonly base: EntryValues }
  | {
      readonly kind: "override"
      readonly target: TargetRef
      readonly override: TargetOverride | undefined
    }
  | { readonly kind: "initially"; readonly initially: Readonly<Record<string, boolean>> }
  | { readonly kind: "refused"; readonly problem: ConnectorText }

export interface EditRequest {
  readonly subject: PageSubject
  readonly entry: ConnectorEntry
  readonly override: TargetOverride | undefined
  readonly edit: EntryEdit
}

type ValueEdit = Exclude<EntryEdit, { readonly kind: "switch" } | { readonly kind: "switch-reset" }>

const refused = (en: string, ja: string): EditPlan => ({ kind: "refused", problem: { en, ja } })

const PER_ACCOUNT = refused(
  "a permission for one account is set for each workspace or bot, not for all of them",
  "アカウントごとの権限は、Workspace やボットごとに決めます",
)

function without<V>(record: Readonly<Record<string, V>>, key: string): Record<string, V> {
  const { [key]: _dropped, ...rest } = record
  return rest
}

function withKey<V>(
  record: Readonly<Record<string, V>> | undefined,
  key: string,
  value: V | undefined,
): Record<string, V> {
  const base = record ?? {}
  return value === undefined ? without(base, key) : { ...base, [key]: value }
}

function baseEdit(base: EntryValues, edit: ValueEdit): EditPlan {
  switch (edit.kind) {
    case "accounts":
      return { kind: "base", base: { ...base, accounts: [...edit.accounts] } }
    case "accounts-reset":
      return refused(
        "the accounts of an entry have no other value to go back to",
        "このコネクターのアカウントには、戻す先の値がありません",
      )
    case "setting":
      return {
        kind: "base",
        base: { ...base, settings: withKey(base.settings, edit.key, edit.value) },
      }
    case "setting-reset":
      return { kind: "base", base: { ...base, settings: without(base.settings, edit.key) } }
    case "permission":
      if (edit.account !== undefined) return PER_ACCOUNT
      return {
        kind: "base",
        base: { ...base, permissions: withKey(base.permissions, edit.tool, edit.permission) },
      }
    case "permission-reset":
      if (edit.account !== undefined) return PER_ACCOUNT
      return { kind: "base", base: { ...base, permissions: without(base.permissions, edit.tool) } }
  }
}

function prunedTool(tool: ToolPermissionOverride): ToolPermissionOverride | undefined {
  const accounts =
    tool.accounts === undefined || Object.keys(tool.accounts).length === 0
      ? undefined
      : tool.accounts
  if (tool.permission === undefined && accounts === undefined) return undefined
  return {
    ...(tool.permission === undefined ? {} : { permission: tool.permission }),
    ...(accounts === undefined ? {} : { accounts }),
  }
}

function pruned(override: TargetOverride): TargetOverride | undefined {
  const settings =
    override.settings === undefined || Object.keys(override.settings).length === 0
      ? undefined
      : override.settings
  const permissions =
    override.permissions === undefined || Object.keys(override.permissions).length === 0
      ? undefined
      : override.permissions
  const result: TargetOverride = {
    ...(override.enabled === undefined ? {} : { enabled: override.enabled }),
    ...(override.accounts === undefined ? {} : { accounts: override.accounts }),
    ...(settings === undefined ? {} : { settings }),
    ...(permissions === undefined ? {} : { permissions }),
  }
  return Object.keys(result).length === 0 ? undefined : result
}

function withToolPermission(
  override: TargetOverride,
  tool: string,
  account: string | undefined,
  permission: Permission | undefined,
): TargetOverride {
  const current = override.permissions?.[tool] ?? {}
  const next: ToolPermissionOverride =
    account === undefined
      ? { ...current, permission }
      : { ...current, accounts: withKey(current.accounts, account, permission) }
  return { ...override, permissions: withKey(override.permissions, tool, prunedTool(next)) }
}

function overrideValueEdit(override: TargetOverride, edit: ValueEdit): TargetOverride {
  switch (edit.kind) {
    case "accounts":
      return { ...override, accounts: [...edit.accounts] }
    case "accounts-reset": {
      const { accounts: _dropped, ...rest } = override
      return rest
    }
    case "setting":
      return { ...override, settings: withKey(override.settings, edit.key, edit.value) }
    case "setting-reset":
      return { ...override, settings: withKey(override.settings, edit.key, undefined) }
    case "permission":
      return withToolPermission(override, edit.tool, edit.account, edit.permission)
    case "permission-reset":
      return withToolPermission(override, edit.tool, edit.account, undefined)
  }
}

function withEnabled(override: TargetOverride, enabled: boolean | undefined): TargetOverride {
  const { enabled: _dropped, ...rest } = override
  return enabled === undefined ? rest : { ...rest, enabled }
}

function planGlobal(targetKind: string, request: EditRequest): EditPlan {
  const { entry, edit } = request
  if (entry.scope.kind !== "global") {
    return refused(
      "this entry belongs to one workspace or bot, so it is not on the page for all of them",
      "このコネクターは 1 つの Workspace かボットのものなので、全体のページにはありません",
    )
  }
  switch (edit.kind) {
    case "switch":
      return { kind: "initially", initially: { ...entry.initially, [targetKind]: edit.on } }
    case "switch-reset":
      return { kind: "initially", initially: without(entry.initially, targetKind) }
    default:
      return baseEdit(entry.base, edit)
  }
}

function planTarget(target: TargetRef, request: EditRequest): EditPlan {
  const { entry, edit } = request
  if (!isVisible(entry.scope, target)) {
    return refused(
      "this workspace or bot cannot see the entry",
      "この Workspace かボットからは、このコネクターが見えません",
    )
  }
  const current = request.override ?? {}
  const owned = entry.scope.kind === "target" && sameTarget(entry.scope.target, target)
  const overrideOf = (next: TargetOverride): EditPlan => ({
    kind: "override",
    target,
    override: pruned(next),
  })
  switch (edit.kind) {
    case "switch":
      return overrideOf(withEnabled(current, owned && edit.on ? undefined : edit.on))
    case "switch-reset":
      return overrideOf(withEnabled(current, undefined))
    default:
      if (owned && !("account" in edit && edit.account !== undefined)) {
        return baseEdit(entry.base, edit)
      }
      return overrideOf(overrideValueEdit(current, edit))
  }
}

export function planEdit(request: EditRequest): EditPlan {
  const { subject } = request
  return subject.kind === "global"
    ? planGlobal(subject.targetKind, request)
    : planTarget(subject.target, request)
}
