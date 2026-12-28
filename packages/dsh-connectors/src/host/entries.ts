import {
  type AdmissionRequest,
  CONNECTOR_ID,
  type ConnectorEntries,
  type ConnectorEntry,
  type ConnectorJson,
  type ConnectorScope,
  type ConnectorText,
  type Disposer,
  type EntryChange,
  type EntryValues,
  type EscalationRequest,
  type NewEntry,
  type OverrideChange,
  type ResolvedTarget,
  type SourceCatalogView,
  type TargetKind,
  type TargetOverride,
  type TargetRef,
} from "../contract"
import { duplicateTargets, isVisible, sameTarget, visibleEntries } from "../shared/entries"
import { type ResolutionEntry, type ResolutionKind, resolveTarget } from "../shared/resolution"
import { checkEntryValues, checkOverride } from "../shared/values"
import type { ConnectorAttachments } from "./attachments"
import type { ConnectorRegistry } from "./connectors"
import type { ConsentStore } from "./consents"
import type { DefinitionResolver } from "./definitions"
import type { TargetKindRegistry } from "./kinds"
import type { Memo } from "./memo"
import type { PendingCalls } from "./pending-calls"
import type { WriteQueue } from "./queue"
import type { ConnectorRepository } from "./repository"
import type { SourceRegistry } from "./sources"

export interface ConnectorEntriesDeps {
  readonly repository: ConnectorRepository
  readonly queue: WriteQueue
  readonly sources: SourceRegistry
  readonly connectors: ConnectorRegistry
  readonly kinds: TargetKindRegistry
  readonly definitions: DefinitionResolver
  readonly consents: ConsentStore
  readonly pending: PendingCalls
  readonly attachments: ConnectorAttachments
  readonly memo: Memo
  readonly newId: () => string
  readonly now: () => number
  readonly onChange: () => void
  readonly subscribe: (listener: () => void) => Disposer
}

export function scopeRefusal(
  scope: ConnectorScope,
  initially: Readonly<Record<string, boolean>> | undefined,
  kinds: TargetKindRegistry,
): ConnectorText | undefined {
  if (scope.kind === "global") return undefined
  const target = scope.target
  const kind = kinds.get(target.kind)
  if (kind === undefined) {
    return { en: `target kind "${target.kind}" is not registered` }
  }
  if (!kind.ownsScope) {
    return { en: `target kind "${target.kind}" cannot hold entries` }
  }
  if (!kind.list().some((view) => sameTarget(view, target))) {
    return { en: `target "${target.kind}/${target.id}" is not listed` }
  }
  if (initially !== undefined) {
    return { en: "initially is only for a global entry" }
  }
  return undefined
}

export function initiallyProblem(initially: Readonly<Record<string, boolean>>): string | undefined {
  if (typeof initially !== "object" || initially === null || Array.isArray(initially)) {
    return "initially must be an object"
  }
  for (const [kind, enabled] of Object.entries(initially)) {
    if (!CONNECTOR_ID.test(kind)) return `initial target kind "${kind}" is not a target kind id`
    if (typeof enabled !== "boolean") return `initially.${kind} must be true or false`
  }
  return undefined
}

export function connectorOfEntry(
  entry: ConnectorEntry,
  sources: SourceRegistry,
): string | undefined {
  const source = sources.get(entry.source.id)
  if (source === undefined) return undefined
  const parsed = source.parseInput(entry.source.input)
  if (!parsed.ok) return undefined
  return source.connectorOf(parsed.value)
}

function resolutionKindOf(kind: TargetKind, target: TargetRef): ResolutionKind {
  const capabilities = kind.capabilities(target)
  const admit = kind.admit
  const escalate = kind.escalate
  return {
    id: kind.id,
    capabilities: capabilities.keys,
    ...(kind.sessionClasses === undefined ? {} : { sessionClasses: kind.sessionClasses }),
    ...(admit === undefined
      ? {}
      : { admit: (request: AdmissionRequest) => admit.call(kind, request) }),
    ...(escalate === undefined
      ? {}
      : {
          escalate: (request: EscalationRequest) => escalate.call(kind, request),
        }),
  }
}

export function createConnectorEntries(deps: ConnectorEntriesDeps): ConnectorEntries {
  const catalog: SourceCatalogView = {
    connector: (id) => deps.connectors.get(id),
  }
  const notFound = (entryId: string): EntryChange => ({
    ok: false,
    refusal: { kind: "not-found", entry: entryId },
  })
  const duplicateCheck = (
    scope: ConnectorScope,
    connector: string,
    ignoreEntryId: string | undefined,
  ): readonly TargetRef[] | undefined =>
    duplicateTargets(
      scope,
      connector,
      deps.repository.entries().map((entry) => ({
        entry,
        connector: connectorOfEntry(entry, deps.sources),
      })),
      ignoreEntryId,
    )
  const resolveTargetNow = (
    target: TargetRef,
    overrideOf: (entryId: string) => TargetOverride | undefined,
  ): ResolvedTarget => {
    const kind = deps.kinds.get(target.kind)
    if (kind === undefined) {
      throw new Error(`connector-hub: target kind "${target.kind}" is not registered`)
    }
    const view = kind.list().find((candidate) => sameTarget(candidate, target))
    if (view === undefined) {
      throw new Error(`connector-hub: target "${target.kind}/${target.id}" is not listed`)
    }
    const entries: ResolutionEntry[] = visibleEntries(deps.repository.entries(), target).map(
      (entry) => deps.definitions.resolve(entry),
    )
    return resolveTarget({
      target: view,
      kind: resolutionKindOf(kind, target),
      entries,
      overrideOf,
    })
  }
  return {
    list() {
      return deps.repository.entries()
    },
    get(entryId) {
      return deps.repository.entry(entryId)
    },
    add(input: NewEntry): Promise<EntryChange> {
      return deps.queue.run(async () => {
        const source = deps.sources.get(input.source.id)
        if (source === undefined) {
          return { ok: false, refusal: { kind: "source-missing", source: input.source.id } }
        }
        const parsed = source.parseInput(input.source.input)
        if (!parsed.ok) {
          return { ok: false, refusal: { kind: "invalid-input", problem: parsed.problem } }
        }
        const connector = source.connectorOf(parsed.value)
        const scopeProblem = scopeRefusal(input.scope, input.initially, deps.kinds)
        if (scopeProblem !== undefined) {
          return { ok: false, refusal: { kind: "scope", reason: scopeProblem } }
        }
        if (input.initially !== undefined) {
          const problem = initiallyProblem(input.initially)
          if (problem !== undefined) {
            return { ok: false, refusal: { kind: "invalid-input", problem: { en: problem } } }
          }
        }
        const duplicates = duplicateCheck(input.scope, connector, undefined)
        if (duplicates !== undefined) {
          return { ok: false, refusal: { kind: "duplicate", connector, targets: duplicates } }
        }
        const initialState = source.initialState(parsed.value)
        const built = source.build(parsed.value, initialState, catalog)
        const definition = built.kind === "definition" ? built.definition : undefined
        const checked = checkEntryValues(definition, input.base)
        if (!checked.ok) {
          return {
            ok: false,
            refusal: { kind: "invalid-values", problem: { en: checked.problem } },
          }
        }
        const entry: ConnectorEntry = {
          id: deps.newId(),
          source: { id: input.source.id, input: parsed.value },
          scope: input.scope,
          base: checked.values,
          initially: input.initially === undefined ? {} : { ...input.initially },
          createdAt: deps.now(),
        }
        await deps.repository.putEntry(entry)
        await deps.repository.putState(entry.id, initialState)
        deps.onChange()
        return { ok: true, entry }
      })
    },
    remove(entryId: string): Promise<void> {
      return deps.queue.run(async () => {
        await deps.repository.deleteEntry(entryId)
        await deps.repository.deleteState(entryId)
        await deps.repository.deleteOverridesOfEntry(entryId)
        await deps.consents.revoke(entryId)
        await deps.attachments.releaseEntry(entryId)
        deps.definitions.forget(entryId)
        deps.onChange()
      })
    },
    setInput(entryId: string, rawInput: ConnectorJson): Promise<EntryChange> {
      return deps.queue.run(async () => {
        const entry = deps.repository.entry(entryId)
        if (entry === undefined) return notFound(entryId)
        const source = deps.sources.get(entry.source.id)
        if (source === undefined) {
          return { ok: false, refusal: { kind: "source-missing", source: entry.source.id } }
        }
        const parsed = source.parseInput(rawInput)
        if (!parsed.ok) {
          return { ok: false, refusal: { kind: "invalid-input", problem: parsed.problem } }
        }
        const connector = source.connectorOf(parsed.value)
        const duplicates = duplicateCheck(entry.scope, connector, entryId)
        if (duplicates !== undefined) {
          return { ok: false, refusal: { kind: "duplicate", connector, targets: duplicates } }
        }
        const storedState = deps.repository.state(entryId)
        if (storedState === undefined) {
          return {
            ok: false,
            refusal: {
              kind: "invalid-input",
              problem: { en: `the entry "${entryId}" has no stored state` },
            },
          }
        }
        const previous = source.parseState(storedState)
        if (!previous.ok) {
          return { ok: false, refusal: { kind: "invalid-input", problem: previous.problem } }
        }
        const nextState = source.reviseState(previous.value, parsed.value)
        const built = source.build(parsed.value, nextState, catalog)
        const definition = built.kind === "definition" ? built.definition : undefined
        const checked = checkEntryValues(definition, entry.base)
        if (!checked.ok) {
          return {
            ok: false,
            refusal: { kind: "invalid-values", problem: { en: checked.problem } },
          }
        }
        const updated: ConnectorEntry = {
          ...entry,
          source: { id: entry.source.id, input: parsed.value },
          base: checked.values,
        }
        await deps.repository.putEntry(updated)
        await deps.repository.putState(entryId, nextState)
        await deps.consents.revoke(entryId)
        await deps.pending.deleteEntry(entryId)
        await deps.attachments.releaseEntry(entryId)
        deps.definitions.forget(entryId)
        deps.onChange()
        return { ok: true, entry: updated }
      })
    },
    setBase(entryId: string, base: EntryValues): Promise<EntryChange> {
      return deps.queue.run(async () => {
        const entry = deps.repository.entry(entryId)
        if (entry === undefined) return notFound(entryId)
        const built = deps.definitions.resolve(entry)
        const definition = built.state === "built" ? built.definition : undefined
        const checked = checkEntryValues(definition, base)
        if (!checked.ok) {
          return {
            ok: false,
            refusal: { kind: "invalid-values", problem: { en: checked.problem } },
          }
        }
        const updated: ConnectorEntry = { ...entry, base: checked.values }
        await deps.repository.putEntry(updated)
        deps.onChange()
        return { ok: true, entry: updated }
      })
    },
    setInitially(
      entryId: string,
      initially: Readonly<Record<string, boolean>>,
    ): Promise<EntryChange> {
      return deps.queue.run(async () => {
        const entry = deps.repository.entry(entryId)
        if (entry === undefined) return notFound(entryId)
        if (entry.scope.kind !== "global") {
          return {
            ok: false,
            refusal: {
              kind: "scope",
              reason: { en: "initially is only for a global entry" },
            },
          }
        }
        const problem = initiallyProblem(initially)
        if (problem !== undefined) {
          return { ok: false, refusal: { kind: "invalid-input", problem: { en: problem } } }
        }
        const updated: ConnectorEntry = { ...entry, initially: { ...initially } }
        await deps.repository.putEntry(updated)
        deps.onChange()
        return { ok: true, entry: updated }
      })
    },
    override(target, entryId) {
      return deps.repository.override(target, entryId)
    },
    setOverride(
      target: TargetRef,
      entryId: string,
      override: TargetOverride | undefined,
    ): Promise<OverrideChange> {
      return deps.queue.run(async () => {
        const entry = deps.repository.entry(entryId)
        if (entry === undefined) {
          return { ok: false, refusal: { kind: "not-found", entry: entryId } }
        }
        if (!isVisible(entry.scope, target)) {
          return { ok: false, refusal: { kind: "not-visible", entry: entryId } }
        }
        const kind = deps.kinds.get(target.kind)
        if (kind === undefined || !kind.list().some((view) => sameTarget(view, target))) {
          return { ok: false, refusal: { kind: "not-visible", entry: entryId } }
        }
        const built = deps.definitions.resolve(entry)
        const definition = built.state === "built" ? built.definition : undefined
        const connector = built.state === "source-missing" ? undefined : built.connector
        let checked: TargetOverride | undefined
        if (override !== undefined) {
          const result = checkOverride(definition, override)
          if (!result.ok) {
            return {
              ok: false,
              refusal: { kind: "invalid-values", problem: { en: result.problem } },
            }
          }
          checked = result.value
        }
        const before = resolveTargetNow(target, (id) => deps.repository.override(target, id))
        const after = resolveTargetNow(target, (id) =>
          id === entryId ? checked : deps.repository.override(target, id),
        )
        const beforeEntry = before.entries.find((resolved) => resolved.entry.id === entryId)
        const afterEntry = after.entries.find((resolved) => resolved.entry.id === entryId)
        if (beforeEntry === undefined || afterEntry === undefined) {
          return { ok: false, refusal: { kind: "not-visible", entry: entryId } }
        }
        if (!beforeEntry.switch.on && afterEntry.switch.on && afterEntry.blocks.length > 0) {
          return { ok: false, refusal: { kind: "blocked", blocks: afterEntry.blocks } }
        }
        if (beforeEntry.switch.on && !afterEntry.switch.on) {
          const requiring: string[] = []
          for (const resolved of before.entries) {
            if (resolved.entry.id === entryId || !resolved.active) continue
            const other = deps.repository.entry(resolved.entry.id)
            if (other === undefined) continue
            const otherBuilt = deps.definitions.resolve(other)
            if (otherBuilt.state !== "built") continue
            const required = otherBuilt.definition.requires?.connectors ?? []
            if (
              connector !== undefined &&
              required.includes(connector) &&
              !requiring.includes(otherBuilt.connector)
            ) {
              requiring.push(otherBuilt.connector)
            }
          }
          if (requiring.length > 0) {
            return { ok: false, refusal: { kind: "required", connectors: requiring } }
          }
        }
        if (checked === undefined) await deps.repository.deleteOverride(target, entryId)
        else await deps.repository.putOverride(target, entryId, checked)
        deps.onChange()
        return { ok: true, override: checked }
      })
    },
    resolve(target) {
      return deps.memo.get(`resolve:${JSON.stringify([target.kind, target.id])}`, () =>
        resolveTargetNow(target, (entryId) => deps.repository.override(target, entryId)),
      )
    },
    subscribe(listener) {
      return deps.subscribe(listener)
    },
  }
}
