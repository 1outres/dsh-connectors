import type {
  ConnectorEntry,
  ConnectorScope,
  ResolvedSwitch,
  TargetOverride,
  TargetRef,
} from "../contract"

export function sameTarget(left: TargetRef, right: TargetRef): boolean {
  return left.kind === right.kind && left.id === right.id
}

export function isVisible(scope: ConnectorScope, target: TargetRef): boolean {
  return scope.kind === "global" || (scope.kind === "target" && sameTarget(scope.target, target))
}

export function visibleEntries<T extends { readonly scope: ConnectorScope }>(
  entries: readonly T[],
  target: TargetRef,
): T[] {
  return entries.filter((entry) => isVisible(entry.scope, target))
}

export function resolveSwitch(
  entry: ConnectorEntry,
  targetKind: string,
  override: TargetOverride | undefined,
): ResolvedSwitch {
  if (override?.enabled !== undefined) return { on: override.enabled, overridden: true }
  if (entry.scope.kind === "global") {
    return { on: entry.initially[targetKind] ?? false, overridden: false }
  }
  return { on: true, overridden: false }
}

export interface DuplicateEntry {
  readonly entry: ConnectorEntry
  readonly connector: string | undefined
}

export function duplicateTargets(
  scope: ConnectorScope,
  connector: string,
  entries: readonly DuplicateEntry[],
  ignoreEntryId: string | undefined,
): readonly TargetRef[] | undefined {
  const same = entries.filter(
    (item) => item.entry.id !== ignoreEntryId && item.connector === connector,
  )
  if (same.length === 0) return undefined
  if (scope.kind === "global") {
    return same.flatMap((item) =>
      item.entry.scope.kind === "target" ? [item.entry.scope.target] : [],
    )
  }
  const target = scope.target
  const clash = same.some(
    (item) => item.entry.scope.kind === "global" || sameTarget(item.entry.scope.target, target),
  )
  return clash ? [target] : undefined
}
