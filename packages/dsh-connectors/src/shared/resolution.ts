import type {
  Admission,
  AdmissionRequest,
  AnyConnectorDefinition,
  CapabilityKey,
  ConnectorEntry,
  ConnectorEntryView,
  ConnectorText,
  EntryBlock,
  EscalationRequest,
  Permission,
  ResolvedDetails,
  ResolvedEntry,
  ResolvedSwitch,
  ResolvedTarget,
  SessionClass,
  TargetOverride,
  TargetView,
} from "../contract"
import { isVisible, resolveSwitch } from "./entries"
import { effectivePermission } from "./permissions"
import { effectiveValues } from "./values"

export type ResolutionEntry =
  | { readonly state: "source-missing"; readonly entry: ConnectorEntry }
  | {
      readonly state: "problem"
      readonly entry: ConnectorEntry
      readonly connector?: string
      readonly problem: ConnectorText
      readonly unfinished?: true
    }
  | {
      readonly state: "built"
      readonly entry: ConnectorEntry
      readonly connector: string
      readonly definition: AnyConnectorDefinition
    }

export interface ResolutionKind {
  readonly id: string
  readonly capabilities: readonly CapabilityKey[]
  readonly sessionClasses?: readonly SessionClass[]
  readonly admit?: (request: AdmissionRequest) => Admission
  readonly escalate?: (request: EscalationRequest) => Permission
}

export interface ResolveTargetInput {
  readonly target: TargetView
  readonly kind: ResolutionKind
  readonly entries: readonly ResolutionEntry[]
  readonly overrideOf: (entryId: string) => TargetOverride | undefined
}

interface Candidate {
  readonly item: ResolutionEntry
  readonly view: ConnectorEntryView
  readonly connector: string | undefined
  readonly definition: AnyConnectorDefinition | undefined
  readonly override: TargetOverride | undefined
  readonly switch: ResolvedSwitch
  readonly leading: EntryBlock | undefined
  readonly targetKind: EntryBlock | undefined
  readonly capabilities: EntryBlock | undefined
  readonly sessionClass: EntryBlock | undefined
  readonly admission: EntryBlock | undefined
  readonly conflict: EntryBlock | undefined
}

interface ConnectorSets {
  readonly present: ReadonlySet<string>
  readonly active: ReadonlySet<string>
}

function connectorOf(item: ResolutionEntry): string | undefined {
  return item.state === "source-missing" ? undefined : item.connector
}

function definitionOf(item: ResolutionEntry): AnyConnectorDefinition | undefined {
  return item.state === "built" ? item.definition : undefined
}

function visibleEntriesOf(input: ResolveTargetInput): ResolutionEntry[] {
  return input.entries.filter((item) => isVisible(item.entry.scope, input.target))
}

function conflictsOf(entries: readonly ResolutionEntry[]): ReadonlyMap<string, readonly string[]> {
  const groups = new Map<string, string[]>()
  for (const item of entries) {
    const connector = connectorOf(item)
    if (connector === undefined) continue
    const group = groups.get(connector)
    if (group === undefined) groups.set(connector, [item.entry.id])
    else group.push(item.entry.id)
  }
  const conflicts = new Map<string, readonly string[]>()
  for (const [connector, ids] of groups) {
    if (ids.length > 1) conflicts.set(connector, ids)
  }
  return conflicts
}

function conflictBlock(
  connector: string | undefined,
  conflicts: ReadonlyMap<string, readonly string[]>,
): EntryBlock | undefined {
  if (connector === undefined) return undefined
  const entries = conflicts.get(connector)
  return entries === undefined ? undefined : { kind: "conflict", entries }
}

function leadingBlock(item: ResolutionEntry): EntryBlock | undefined {
  if (item.state === "source-missing") {
    return { kind: "source-missing", source: item.entry.source.id }
  }
  if (item.state === "problem") {
    return {
      kind: "build-problem",
      problem: item.problem,
      ...(item.unfinished === true ? { unfinished: true } : {}),
    }
  }
  return undefined
}

function targetKindBlock(
  definition: AnyConnectorDefinition,
  target: TargetView,
): EntryBlock | undefined {
  const allowed = definition.requires?.targetKinds
  if (allowed === undefined || allowed.includes(target.kind)) return undefined
  return { kind: "target-kind", allowed: [...allowed] }
}

function capabilitiesBlock(
  definition: AnyConnectorDefinition,
  kind: ResolutionKind,
): EntryBlock | undefined {
  const required = definition.requires?.capabilities ?? []
  const missing = required.filter((key) => !kind.capabilities.includes(key))
  return missing.length === 0 ? undefined : { kind: "capabilities", missing }
}

function sessionClassBlock(
  definition: AnyConnectorDefinition,
  kind: ResolutionKind,
  target: TargetView,
): EntryBlock | undefined {
  const sessionClass = definition.sessions?.[target.kind]
  if (sessionClass === undefined) return undefined
  const present = (kind.sessionClasses ?? []).some((candidate) => candidate.id === sessionClass)
  return present ? undefined : { kind: "session-class", sessionClass }
}

function admissionBlock(
  definition: AnyConnectorDefinition,
  kind: ResolutionKind,
  target: TargetView,
  view: ConnectorEntryView,
  connector: string,
): EntryBlock | undefined {
  if (kind.admit === undefined) return undefined
  const request: AdmissionRequest = {
    target: { kind: target.kind, id: target.id },
    entry: view,
    connector,
    capabilities: definition.requires?.capabilities ?? [],
  }
  const admission = kind.admit(request)
  return admission.admitted ? undefined : { kind: "admission", reason: admission.reason }
}

function requirementsBlocks(
  definition: AnyConnectorDefinition,
  connectors: ConnectorSets,
): EntryBlock[] {
  const required = definition.requires?.connectors ?? []
  const missing = required.filter((connector) => !connectors.present.has(connector))
  const off = required.filter(
    (connector) => connectors.present.has(connector) && !connectors.active.has(connector),
  )
  const blocks: EntryBlock[] = []
  if (missing.length > 0) blocks.push({ kind: "requirements-missing", connectors: missing })
  if (off.length > 0) blocks.push({ kind: "requirements-off", connectors: off })
  return blocks
}

function viewOf(item: ResolutionEntry, connector: string | undefined): ConnectorEntryView {
  return {
    id: item.entry.id,
    source: item.entry.source.id,
    ...(connector === undefined ? {} : { connector }),
    scope: item.entry.scope,
  }
}

function candidateOf(
  item: ResolutionEntry,
  input: ResolveTargetInput,
  conflicts: ReadonlyMap<string, readonly string[]>,
): Candidate {
  const connector = connectorOf(item)
  const definition = definitionOf(item)
  const view = viewOf(item, connector)
  const override = input.overrideOf(item.entry.id)
  const admission =
    definition === undefined || connector === undefined
      ? undefined
      : admissionBlock(definition, input.kind, input.target, view, connector)
  return {
    item,
    view,
    connector,
    definition,
    override,
    switch: resolveSwitch(item.entry, input.target.kind, override),
    leading: leadingBlock(item),
    targetKind: definition === undefined ? undefined : targetKindBlock(definition, input.target),
    capabilities: definition === undefined ? undefined : capabilitiesBlock(definition, input.kind),
    sessionClass:
      definition === undefined
        ? undefined
        : sessionClassBlock(definition, input.kind, input.target),
    admission,
    conflict: conflictBlock(connector, conflicts),
  }
}

function baseActive(candidate: Candidate): boolean {
  return (
    candidate.switch.on &&
    candidate.leading === undefined &&
    candidate.targetKind === undefined &&
    candidate.capabilities === undefined &&
    candidate.sessionClass === undefined &&
    candidate.admission === undefined &&
    candidate.conflict === undefined
  )
}

function activeEntriesOf(candidates: readonly Candidate[]): ReadonlySet<string> {
  const active = new Set<string>()
  for (const candidate of candidates) {
    if (baseActive(candidate)) active.add(candidate.view.id)
  }
  let changed = true
  while (changed) {
    changed = false
    const activeConnectors = new Set<string>()
    for (const candidate of candidates) {
      if (active.has(candidate.view.id) && candidate.connector !== undefined) {
        activeConnectors.add(candidate.connector)
      }
    }
    for (const candidate of candidates) {
      if (!active.has(candidate.view.id)) continue
      const required = candidate.definition?.requires?.connectors ?? []
      if (!required.every((connector) => activeConnectors.has(connector))) {
        active.delete(candidate.view.id)
        changed = true
      }
    }
  }
  return active
}

function connectorSets(
  candidates: readonly Candidate[],
  active: ReadonlySet<string>,
): ConnectorSets {
  const present = new Set<string>()
  const activeConnectors = new Set<string>()
  for (const candidate of candidates) {
    if (candidate.connector === undefined) continue
    present.add(candidate.connector)
    if (active.has(candidate.view.id)) activeConnectors.add(candidate.connector)
  }
  return { present, active: activeConnectors }
}

function blocksOf(candidate: Candidate, connectors: ConnectorSets): EntryBlock[] {
  const blocks: EntryBlock[] = []
  if (candidate.leading !== undefined) blocks.push(candidate.leading)
  if (candidate.targetKind !== undefined) blocks.push(candidate.targetKind)
  if (candidate.capabilities !== undefined) blocks.push(candidate.capabilities)
  if (candidate.definition !== undefined) {
    blocks.push(...requirementsBlocks(candidate.definition, connectors))
  }
  if (candidate.sessionClass !== undefined) blocks.push(candidate.sessionClass)
  if (candidate.admission !== undefined) blocks.push(candidate.admission)
  if (candidate.conflict !== undefined) blocks.push(candidate.conflict)
  return blocks
}

export function resolveTarget(input: ResolveTargetInput): ResolvedTarget {
  const visible = visibleEntriesOf(input)
  const conflicts = conflictsOf(visible)
  const candidates = visible.map((item) => candidateOf(item, input, conflicts))
  const active = activeEntriesOf(candidates)
  const connectors = connectorSets(candidates, active)
  const entries: ResolvedEntry[] = candidates.map((candidate) => {
    const values = effectiveValues({
      definition: candidate.definition,
      base: candidate.item.entry.base,
      override: candidate.override,
      targetKind: input.target.kind,
      entry: candidate.view,
      target: input.target,
      ...(input.kind.escalate === undefined ? {} : { escalate: input.kind.escalate }),
    })
    const details =
      candidate.definition === undefined
        ? undefined
        : detailsOf(candidate.definition, {
            targetKind: input.target.kind,
            base: candidate.item.entry.base,
            override: candidate.override,
          })
    return {
      entry: candidate.view,
      ...(candidate.definition === undefined ? {} : { name: candidate.definition.name }),
      ...(details === undefined ? {} : { details }),
      ...(candidate.definition?.events === undefined
        ? {}
        : {
            events: {
              urgency: candidate.definition.events.urgency,
              kinds: candidate.definition.events.kinds,
            },
          }),
      switch: candidate.switch,
      blocks: blocksOf(candidate, connectors),
      active: active.has(candidate.view.id),
      values,
    }
  })
  return { target: input.target, entries }
}

function detailsOf(
  definition: AnyConnectorDefinition,
  scope: {
    readonly targetKind: string
    readonly base: ConnectorEntry["base"]
    readonly override: TargetOverride | undefined
  },
): ResolvedDetails {
  return {
    settings: definition.settings ?? [],
    tools: definition.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      readOnly: tool.readOnly ?? false,
      requires: tool.requires ?? [],
      permission: effectivePermission({
        tool,
        targetKind: scope.targetKind,
        base: scope.base,
        ...(scope.override === undefined ? {} : { override: scope.override }),
      }),
    })),
  }
}
