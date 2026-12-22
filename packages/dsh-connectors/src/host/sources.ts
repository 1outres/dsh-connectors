import {
  type AnyConnectorSource,
  CONNECTOR_ID,
  type ConnectorJson,
  type SourceHandle,
  type SourceItem,
} from "../contract"
import { CATALOG_SOURCE_ID } from "./catalog-source"
import type { WriteQueue } from "./queue"
import type { ConnectorRepository } from "./repository"

export interface SourceRegistry {
  register(source: AnyConnectorSource): SourceHandle
  get(sourceId: string): AnyConnectorSource | undefined
  list(): readonly SourceItem[]
  generation(): number
}

export interface SourceRegistryDeps {
  readonly repository: ConnectorRepository
  readonly queue: WriteQueue
  readonly onChange: () => void
}

export function createSourceRegistry(deps: SourceRegistryDeps): SourceRegistry {
  const sources = new Map<string, AnyConnectorSource>()
  let changeCount = 0
  return {
    register(source) {
      if (typeof source.id !== "string" || !CONNECTOR_ID.test(source.id)) {
        throw new Error(
          `connector-hub: source id "${String(source.id)}" must be lower-case letters, digits and _, starting with a letter, at most 32 characters`,
        )
      }
      if (sources.has(source.id)) {
        throw new Error(`connector-hub: source "${source.id}" is already registered`)
      }
      sources.set(source.id, source)
      changeCount++
      deps.onChange()
      let disposed = false
      const handle: SourceHandle = {
        writeState(entryId: string, rawState: ConnectorJson): Promise<void> {
          return deps.queue.run(async () => {
            if (disposed || sources.get(source.id) !== source) {
              throw new Error(`connector-hub: source "${source.id}" is not registered`)
            }
            const entry = deps.repository.entry(entryId)
            if (entry === undefined) {
              throw new Error(`connector-hub: no entry "${entryId}"`)
            }
            if (entry.source.id !== source.id) {
              throw new Error(`connector-hub: entry "${entryId}" is not from source "${source.id}"`)
            }
            const parsed = source.parseState(rawState)
            if (!parsed.ok) {
              throw new Error(
                `connector-hub: source "${source.id}" refused the state: ${parsed.problem.en}`,
              )
            }
            await deps.repository.putState(entryId, parsed.value)
            deps.onChange()
          })
        },
        dispose: (): void => {
          if (disposed) return
          disposed = true
          if (sources.get(source.id) !== source) return
          sources.delete(source.id)
          changeCount++
          deps.onChange()
        },
      }
      return handle
    },
    get(sourceId) {
      return sources.get(sourceId)
    },
    list() {
      const items = [...sources.values()].map((source) => ({
        id: source.id,
        label: source.label,
        description: source.description,
        icon: source.icon,
      }))
      return items.sort((left, right) => {
        if (left.id === CATALOG_SOURCE_ID) return right.id === CATALOG_SOURCE_ID ? 0 : -1
        if (right.id === CATALOG_SOURCE_ID) return 1
        return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
      })
    },
    generation() {
      return changeCount
    },
  }
}
