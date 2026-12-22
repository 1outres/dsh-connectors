import type {
  ConnectionView,
  ConnectorIcon,
  ConnectorReadiness,
  ConnectorText,
  SourceItem,
} from "../../contract"
import type { EntryView, HubPage } from "../../shared/hub-views"

export type RowStatus =
  | { readonly kind: "unfinished" }
  | { readonly kind: "blocked" }
  | { readonly kind: "readiness"; readonly readiness: ConnectorReadiness }
  | { readonly kind: "none" }

export type RowMeta =
  | { readonly kind: "summary"; readonly text: string }
  | { readonly kind: "accounts"; readonly names: readonly string[] }
  | { readonly kind: "no-account" }
  | { readonly kind: "description"; readonly text: ConnectorText }
  | { readonly kind: "none" }

export function connectionLabel(connection: Pick<ConnectionView, "label">): string {
  return connection.label
}

export function accountNames(
  ids: readonly string[],
  connections: readonly ConnectionView[],
): string[] {
  return ids.flatMap((id) => {
    const connection = connections.find((candidate) => candidate.id === id)
    return connection === undefined ? [] : [connectionLabel(connection)]
  })
}

export function rowMetaOf(
  entry: EntryView,
  connections: readonly ConnectionView[] | undefined,
): RowMeta {
  if (entry.summary !== undefined) return { kind: "summary", text: entry.summary }
  if (entry.state.kind !== "built") return { kind: "none" }
  const { definition } = entry.state
  if (definition.accounts !== undefined && connections !== undefined) {
    const names = accountNames(entry.values.accounts, connections)
    return names.length === 0 ? { kind: "no-account" } : { kind: "accounts", names }
  }
  return { kind: "description", text: definition.description }
}

export function rowStatusOf(entry: EntryView): RowStatus {
  const [block] = entry.blocks
  if (block !== undefined) {
    return block.kind === "build-problem" && block.unfinished === true
      ? { kind: "unfinished" }
      : { kind: "blocked" }
  }
  const readiness = entry.readiness
  if (!entry.switch.on || readiness === undefined) return { kind: "none" }
  return readiness.state === "ready" || readiness.state === "disabled"
    ? { kind: "none" }
    : { kind: "readiness", readiness }
}

export function switchLocked(entry: EntryView): boolean {
  return !entry.switch.on && entry.blocks.length > 0
}

export interface EntryGroup {
  readonly key: "global" | "target"
  readonly entries: readonly EntryView[]
}

export function entryGroups(page: HubPage): EntryGroup[] {
  if (page.subject.kind === "global") {
    return page.entries.length === 0 ? [] : [{ key: "global", entries: page.entries }]
  }
  const global = page.entries.filter((entry) => entry.scope.kind === "global")
  const local = page.entries.filter((entry) => entry.scope.kind === "target")
  return [
    ...(global.length > 0 ? [{ key: "global" as const, entries: global }] : []),
    ...(local.length > 0 ? [{ key: "target" as const, entries: local }] : []),
  ]
}

export function entryName(entry: EntryView): ConnectorText {
  if (entry.state.kind === "built") return entry.state.definition.name
  return entry.title ?? { en: entry.connector ?? entry.source }
}

const PLAIN_ICON: ConnectorIcon = { kind: "builtin", name: "connector" }

export function entryIcon(
  entry: EntryView,
  sources: readonly Pick<SourceItem, "id" | "icon">[],
): ConnectorIcon {
  if (entry.state.kind === "built") return entry.state.definition.icon
  return sources.find((source) => source.id === entry.source)?.icon ?? PLAIN_ICON
}
