import type {
  ConnectorEntry,
  ConnectorImports,
  ConnectorJson,
  EntryImportResult,
  ImportedEntry,
  ImportedOverride,
  SourceCatalogView,
  TargetRef,
} from "../contract"
import { duplicateTargets, isVisible, sameTarget } from "../shared/entries"
import { checkEntryValues, checkOverride } from "../shared/values"
import type { ConnectorRegistry } from "./connectors"
import { connectorOfEntry, initiallyProblem, scopeRefusal } from "./entries"
import type { TargetKindRegistry } from "./kinds"
import type { WriteQueue } from "./queue"
import type { ConnectorRepository } from "./repository"
import type { SourceRegistry } from "./sources"

export interface ConnectorEntryImportsDeps {
  readonly repository: ConnectorRepository
  readonly queue: WriteQueue
  readonly sources: SourceRegistry
  readonly connectors: ConnectorRegistry
  readonly kinds: TargetKindRegistry
  readonly newId: () => string
  readonly onChange: () => void
}

const refusal = (problem: string): EntryImportResult => ({
  ok: false,
  refusal: { kind: "invalid-input", problem: { en: problem } },
})

const targetProblem = (target: TargetRef, reason: string): EntryImportResult => ({
  ok: false,
  refusal: { kind: "override-target", target, reason: { en: reason } },
})

const overrideProblem = (target: TargetRef, problem: string): EntryImportResult => ({
  ok: false,
  refusal: { kind: "invalid-override", target, problem: { en: problem } },
})

const targetKey = (target: TargetRef) => JSON.stringify([target.kind, target.id])

const isTargetRef = (value: unknown): value is TargetRef =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { readonly kind?: unknown }).kind === "string" &&
  typeof (value as { readonly id?: unknown }).id === "string"

export function createEntryImports(deps: ConnectorEntryImportsDeps): ConnectorImports["entry"] {
  const catalog: SourceCatalogView = { connector: (id) => deps.connectors.get(id) }
  const duplicateCheck = (scope: ImportedEntry["scope"], connector: string) =>
    duplicateTargets(
      scope,
      connector,
      deps.repository.entries().map((entry) => ({
        entry,
        connector: connectorOfEntry(entry, deps.sources),
      })),
      undefined,
    )
  const checkOverrides = (
    imported: ImportedEntry,
    definition: Parameters<typeof checkOverride>[0],
  ):
    | { readonly ok: true; readonly overrides: readonly ImportedOverride[] }
    | { readonly ok: false; readonly result: EntryImportResult } => {
    const list = imported.overrides ?? []
    if (!Array.isArray(list)) return { ok: false, result: refusal("overrides must be a list") }
    const seen = new Set<string>()
    const checked: ImportedOverride[] = []
    for (const item of list) {
      if (typeof item !== "object" || item === null || !isTargetRef(item.target)) {
        return { ok: false, result: refusal("an override needs a target") }
      }
      const target = item.target
      const kind = deps.kinds.get(target.kind)
      if (kind === undefined) {
        return {
          ok: false,
          result: targetProblem(target, `target kind "${target.kind}" is not registered`),
        }
      }
      if (!kind.list().some((view) => sameTarget(view, target))) {
        return {
          ok: false,
          result: targetProblem(target, `target "${target.kind}/${target.id}" is not listed`),
        }
      }
      if (!isVisible(imported.scope, target)) {
        return {
          ok: false,
          result: targetProblem(target, "the entry is not visible to this target"),
        }
      }
      const key = targetKey(target)
      if (seen.has(key)) {
        return {
          ok: false,
          result: targetProblem(target, "the overrides name this target twice"),
        }
      }
      seen.add(key)
      const result = checkOverride(definition, item.override)
      if (!result.ok) {
        return { ok: false, result: overrideProblem(target, result.problem) }
      }
      checked.push({ target, override: result.value })
    }
    return { ok: true, overrides: checked }
  }
  return (imported: ImportedEntry): Promise<EntryImportResult> =>
    deps.queue.run(async () => {
      if (
        typeof imported.createdAt !== "number" ||
        !Number.isInteger(imported.createdAt) ||
        imported.createdAt < 0
      ) {
        return refusal("createdAt must be a non-negative whole number")
      }
      const source = deps.sources.get(imported.source.id)
      if (source === undefined) {
        return { ok: false, refusal: { kind: "source-missing", source: imported.source.id } }
      }
      const parsed = source.parseInput(imported.source.input)
      if (!parsed.ok) {
        return { ok: false, refusal: { kind: "invalid-input", problem: parsed.problem } }
      }
      const connector = source.connectorOf(parsed.value)
      const scopeProblem = scopeRefusal(imported.scope, imported.initially, deps.kinds)
      if (scopeProblem !== undefined) {
        return { ok: false, refusal: { kind: "scope", reason: scopeProblem } }
      }
      if (imported.initially !== undefined) {
        const problem = initiallyProblem(imported.initially)
        if (problem !== undefined) return refusal(problem)
      }
      const duplicates = duplicateCheck(imported.scope, connector)
      if (duplicates !== undefined) {
        return { ok: false, refusal: { kind: "duplicate", connector, targets: duplicates } }
      }
      let state: ConnectorJson
      if (imported.state === undefined) {
        state = source.initialState(parsed.value)
      } else {
        const parsedState = source.parseState(imported.state)
        if (!parsedState.ok) {
          return { ok: false, refusal: { kind: "invalid-state", problem: parsedState.problem } }
        }
        state = parsedState.value
      }
      const built = source.build(parsed.value, state, catalog)
      const definition = built.kind === "definition" ? built.definition : undefined
      const checkedValues = checkEntryValues(definition, imported.base)
      if (!checkedValues.ok) {
        return {
          ok: false,
          refusal: { kind: "invalid-values", problem: { en: checkedValues.problem } },
        }
      }
      const checkedOverrides = checkOverrides(imported, definition)
      if (!checkedOverrides.ok) return checkedOverrides.result
      const entry: ConnectorEntry = {
        id: deps.newId(),
        source: { id: imported.source.id, input: parsed.value },
        scope: imported.scope,
        base: checkedValues.values,
        initially: imported.initially === undefined ? {} : { ...imported.initially },
        createdAt: imported.createdAt,
      }
      await deps.repository.putEntry(entry)
      await deps.repository.putState(entry.id, state)
      for (const item of checkedOverrides.overrides) {
        await deps.repository.putOverride(item.target, entry.id, item.override)
      }
      deps.onChange()
      return { ok: true, entry }
    })
}
