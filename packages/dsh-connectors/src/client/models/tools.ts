import type { ConnectionView, Permission } from "../../contract"
import type { EntryView, PageSubject, ToolView } from "../../shared/hub-views"
import { connectionLabel } from "./rows"

export interface ToolRow {
  readonly tool: ToolView
  readonly effective: Permission
  readonly stored: Permission | undefined
  readonly changed: boolean
}

export interface AccountPermissionRow {
  readonly connectionId: string
  readonly name: string
  readonly effective: Permission
  readonly changed: boolean
}

export interface ToolPermissionRows {
  readonly row: ToolRow
  readonly accounts: readonly AccountPermissionRow[]
}

function ownsValues(subject: PageSubject, entry: EntryView): boolean {
  return subject.kind === "global" || entry.scope.kind === "target"
}

export function toolRows(subject: PageSubject, entry: EntryView): ToolRow[] {
  if (entry.state.kind !== "built") return []
  const owns = ownsValues(subject, entry)
  return entry.state.definition.tools.map((tool) => {
    const stored = owns
      ? entry.base.permissions[tool.name]
      : entry.override?.permissions?.[tool.name]?.permission
    return {
      tool,
      effective: entry.values.permissions[tool.name] ?? tool.permission,
      stored,
      changed: stored !== undefined,
    }
  })
}

export function accountRows(
  subject: PageSubject,
  entry: EntryView,
  row: ToolRow,
  connections: readonly ConnectionView[],
): AccountPermissionRow[] {
  if (subject.kind === "global") return []
  const exceptions = entry.override?.permissions?.[row.tool.name]?.accounts ?? {}
  return entry.values.accounts.flatMap((connectionId) => {
    const connection = connections.find((candidate) => candidate.id === connectionId)
    if (connection === undefined) return []
    const exception = exceptions[connectionId]
    return [
      {
        connectionId,
        name: connectionLabel(connection),
        effective: exception ?? row.effective,
        changed: exception !== undefined,
      },
    ]
  })
}

export function permissionRows(
  subject: PageSubject,
  entry: EntryView,
  connections: readonly ConnectionView[],
): ToolPermissionRows[] {
  return toolRows(subject, entry).map((row) => ({
    row,
    accounts: accountRows(subject, entry, row, connections),
  }))
}

export function settingChanged(subject: PageSubject, entry: EntryView, key: string): boolean {
  return ownsValues(subject, entry)
    ? entry.base.settings[key] !== undefined
    : entry.override?.settings?.[key] !== undefined
}

export function accountsChanged(subject: PageSubject, entry: EntryView): boolean {
  return !ownsValues(subject, entry) && entry.override?.accounts !== undefined
}
