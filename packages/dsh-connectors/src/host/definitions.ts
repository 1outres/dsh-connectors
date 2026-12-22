import type { AnyConnectorDefinition, ConnectorEntry, ConnectorText } from "../contract"
import type { ResolutionEntry } from "../shared/resolution"
import type { ConnectorRegistry } from "./connectors"
import type { ConnectorRepository } from "./repository"
import type { SourceRegistry } from "./sources"

export interface DefinitionResolver {
  resolve(entry: ConnectorEntry): ResolutionEntry
  forget(entryId: string): void
}

export interface DefinitionResolverDeps {
  readonly sources: SourceRegistry
  readonly connectors: ConnectorRegistry
  readonly repository: ConnectorRepository
}

type DefinitionResult =
  | { readonly state: "source-missing" }
  | {
      readonly state: "problem"
      readonly connector?: string
      readonly problem: ConnectorText
      readonly unfinished?: true
    }
  | {
      readonly state: "built"
      readonly connector: string
      readonly definition: AnyConnectorDefinition
    }

interface CacheRecord {
  readonly key: string
  readonly value: DefinitionResult
}

function withEntry(result: DefinitionResult, entry: ConnectorEntry): ResolutionEntry {
  switch (result.state) {
    case "source-missing":
      return { state: "source-missing", entry }
    case "problem":
      return {
        state: "problem",
        entry,
        ...(result.connector === undefined ? {} : { connector: result.connector }),
        problem: result.problem,
        ...(result.unfinished === true ? { unfinished: true } : {}),
      }
    case "built":
      return {
        state: "built",
        entry,
        connector: result.connector,
        definition: result.definition,
      }
  }
}

export function createDefinitionResolver(deps: DefinitionResolverDeps): DefinitionResolver {
  const cache = new Map<string, CacheRecord>()
  return {
    resolve(entry) {
      const source = deps.sources.get(entry.source.id)
      if (source === undefined) {
        return withEntry({ state: "source-missing" }, entry)
      }
      const input = source.parseInput(entry.source.input)
      if (!input.ok) {
        return withEntry({ state: "problem", problem: input.problem }, entry)
      }
      const connector = source.connectorOf(input.value)
      const state = deps.repository.state(entry.id)
      if (state === undefined) {
        return withEntry(
          {
            state: "problem",
            connector,
            problem: { en: `the entry "${entry.id}" has no stored state` },
          },
          entry,
        )
      }
      const key = JSON.stringify([
        entry.source.id,
        entry.source.input,
        state,
        deps.connectors.generation(),
        deps.sources.generation(),
      ])
      const cached = cache.get(entry.id)
      if (cached !== undefined && cached.key === key) {
        return withEntry(cached.value, entry)
      }
      const built = source.build(input.value, state, {
        connector: (id) => deps.connectors.get(id),
      })
      const value: DefinitionResult =
        built.kind === "definition"
          ? {
              state: "built",
              connector,
              definition: built.definition,
            }
          : {
              state: "problem",
              connector,
              problem: built.problem,
              ...(built.unfinished === true ? { unfinished: true } : {}),
            }
      cache.set(entry.id, { key, value })
      return withEntry(value, entry)
    },
    forget(entryId) {
      cache.delete(entryId)
    },
  }
}
