import type {
  AnyConnectorDefinition,
  CapabilityKey,
  ConnectorEntry,
  ConnectorHub,
  ConnectorText,
  EntryBlock,
  EntryValues,
  Permission,
  ResolvedEntry,
  TargetView,
} from "../../contract"
import { catalogChoices } from "../../shared/catalog-choices"
import { connectorToolName } from "../../shared/definition"
import { sameTarget } from "../../shared/entries"
import type {
  DefinitionView,
  EntryState,
  EntryView,
  HubOverview,
  HubPage,
  PageSubject,
  ToolView,
} from "../../shared/hub-views"
import { effectivePermission } from "../../shared/permissions"
import type { ResolutionEntry } from "../../shared/resolution"
import { defaultSettingValues } from "../../shared/settings"
import type { HubInsight } from "../hub"

export type PageHub = Pick<
  ConnectorHub,
  "entries" | "targets" | "sources" | "readiness" | "consents"
>

export interface PageDeps {
  readonly hub: PageHub
  readonly insight: HubInsight
}

function permissionOf(
  tool: AnyConnectorDefinition["tools"][number],
  targetKind: string,
): Permission {
  return tool.permission.byTargetKind?.[targetKind] ?? tool.permission.default
}

function capabilitiesOf(definition: AnyConnectorDefinition): CapabilityKey[] {
  const keys = new Set<CapabilityKey>(definition.requires?.capabilities ?? [])
  for (const tool of definition.tools) for (const key of tool.requires ?? []) keys.add(key)
  return [...keys]
}

export function definitionView(
  definition: AnyConnectorDefinition,
  targetKind: string,
): DefinitionView {
  const tools: ToolView[] = definition.tools.map((tool) => ({
    name: tool.name,
    toolName: connectorToolName(definition.id, tool.name),
    description: tool.description,
    permission: permissionOf(tool, targetKind),
    readOnly: tool.readOnly === true,
  }))
  const hint: ConnectorText | undefined = definition.preparation?.hint
  return {
    id: definition.id,
    name: definition.name,
    description: definition.description,
    icon: definition.icon,
    settings: definition.settings ?? [],
    ...(definition.accounts === undefined ? {} : { accounts: definition.accounts }),
    tools,
    capabilities: capabilitiesOf(definition),
    ...(hint === undefined ? {} : { hint }),
  }
}

function stateOf(resolved: ResolutionEntry, targetKind: string): EntryState {
  switch (resolved.state) {
    case "built":
      return { kind: "built", definition: definitionView(resolved.definition, targetKind) }
    case "source-missing":
      return { kind: "source-missing" }
    case "problem":
      return {
        kind: "problem",
        problem: resolved.problem,
        ...(resolved.unfinished === true ? { unfinished: true } : {}),
      }
  }
}

function summaryOf(deps: PageDeps, entry: ConnectorEntry): string | undefined {
  const source = deps.insight.source(entry.source.id)
  if (source?.summary === undefined) return undefined
  const parsed = source.parseInput(entry.source.input)
  return parsed.ok ? source.summary(parsed.value) : undefined
}

function titleOf(deps: PageDeps, entry: ConnectorEntry): ConnectorText | undefined {
  const source = deps.insight.source(entry.source.id)
  if (source?.title === undefined) return undefined
  const parsed = source.parseInput(entry.source.input)
  return parsed.ok ? source.title(parsed.value) : undefined
}

function leadingBlocks(resolved: ResolutionEntry, targetKind: string): EntryBlock[] {
  switch (resolved.state) {
    case "source-missing":
      return [{ kind: "source-missing", source: resolved.entry.source.id }]
    case "problem":
      return [
        {
          kind: "build-problem",
          problem: resolved.problem,
          ...(resolved.unfinished === true ? { unfinished: true } : {}),
        },
      ]
    case "built": {
      const allowed = resolved.definition.requires?.targetKinds
      return allowed === undefined || allowed.includes(targetKind)
        ? []
        : [{ kind: "target-kind", allowed: [...allowed] }]
    }
  }
}

function globalValues(resolved: ResolutionEntry, targetKind: string): EntryValues {
  const { base } = resolved.entry
  if (resolved.state !== "built") return base
  const { definition } = resolved
  const permissions: Record<string, Permission> = {}
  for (const tool of definition.tools) {
    permissions[tool.name] = effectivePermission({ tool, targetKind, base })
  }
  return {
    accounts: [...base.accounts],
    settings: { ...defaultSettingValues(definition.settings ?? []), ...base.settings },
    permissions,
  }
}

function common(deps: PageDeps, resolved: ResolutionEntry, targetKind: string) {
  const { entry } = resolved
  const summary = summaryOf(deps, entry)
  const title = titleOf(deps, entry)
  return {
    id: entry.id,
    source: entry.source.id,
    ...(resolved.state === "source-missing" ? {} : { connector: resolved.connector }),
    input: entry.source.input,
    ...(summary === undefined ? {} : { summary }),
    ...(title === undefined ? {} : { title }),
    scope: entry.scope,
    createdAt: entry.createdAt,
    state: stateOf(resolved, targetKind),
    base: entry.base,
    initially: entry.initially,
    consents: deps.hub.consents.pending().filter((request) => request.entryId === entry.id),
  }
}

function globalEntryView(deps: PageDeps, entry: ConnectorEntry, targetKind: string): EntryView {
  const resolved = deps.insight.resolve(entry)
  const blocks = leadingBlocks(resolved, targetKind)
  const on = entry.initially[targetKind] ?? false
  return {
    ...common(deps, resolved, targetKind),
    switch: { on, overridden: targetKind in entry.initially },
    blocks,
    active: on && blocks.length === 0,
    values: globalValues(resolved, targetKind),
  }
}

function targetEntryView(
  deps: PageDeps,
  target: TargetView,
  entry: ConnectorEntry,
  resolvedEntry: ResolvedEntry,
): EntryView {
  const resolved = deps.insight.resolve(entry)
  const override = deps.hub.entries.override(target, entry.id)
  return {
    ...common(deps, resolved, target.kind),
    switch: resolvedEntry.switch,
    blocks: resolvedEntry.blocks,
    active: resolvedEntry.active,
    ...(override === undefined ? {} : { override }),
    values: resolvedEntry.values,
    readiness: deps.hub.readiness.readiness(target, entry.id),
  }
}

const byCreation = (left: EntryView, right: EntryView) => left.createdAt - right.createdAt

export function overviewOf(deps: PageDeps): HubOverview {
  return {
    kinds: deps.insight.kinds().map((kind) => ({
      id: kind.id,
      name: kind.name,
      ownsScope: kind.ownsScope,
      ...(kind.sessionClasses === undefined ? {} : { sessionClasses: kind.sessionClasses }),
    })),
    targets: deps.hub.targets(),
    sources: deps.hub.sources(),
  }
}

function catalogOf(deps: PageDeps, subject: PageSubject, capabilities: readonly CapabilityKey[]) {
  return catalogChoices(subject, {
    items: deps.insight.connectors(),
    entries: deps.hub.entries.list().map((entry) => {
      const resolved = deps.insight.resolve(entry)
      return {
        scope: entry.scope,
        ...(resolved.state === "source-missing" ? {} : { connector: resolved.connector }),
      }
    }),
    targets: deps.hub.targets(),
    capabilities,
  })
}

function globalPage(deps: PageDeps, targetKind: string): HubPage {
  const subject: PageSubject = { kind: "global", targetKind }
  if (!deps.insight.kinds().some((kind) => kind.id === targetKind)) {
    throw new Error(`the target kind "${targetKind}" is not registered`)
  }
  const entries = deps.hub.entries
    .list()
    .filter((entry) => entry.scope.kind === "global")
    .map((entry) => globalEntryView(deps, entry, targetKind))
    .sort(byCreation)
  return { subject, entries, catalog: catalogOf(deps, subject, []) }
}

function targetPage(deps: PageDeps, subject: Extract<PageSubject, { kind: "target" }>): HubPage {
  const kind = deps.insight.kinds().find((candidate) => candidate.id === subject.target.kind)
  const target = deps.hub.targets().find((candidate) => sameTarget(candidate, subject.target))
  if (kind === undefined || target === undefined) {
    throw new Error(`the target "${subject.target.kind}/${subject.target.id}" is not listed`)
  }
  const resolved = deps.hub.entries.resolve(target)
  const entries = resolved.entries.flatMap((resolvedEntry) => {
    const entry = deps.hub.entries.get(resolvedEntry.entry.id)
    return entry === undefined ? [] : [targetEntryView(deps, target, entry, resolvedEntry)]
  })
  return {
    subject,
    target,
    entries: entries.sort(byCreation),
    catalog: catalogOf(deps, subject, kind.capabilities(target).keys),
  }
}

export function pageOf(deps: PageDeps, subject: PageSubject): HubPage {
  return subject.kind === "global"
    ? globalPage(deps, subject.targetKind)
    : targetPage(deps, subject)
}
