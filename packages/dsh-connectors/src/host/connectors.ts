import type { AnyConnectorDefinition, CatalogItem, Disposer } from "../contract"
import { definitionProblem } from "../shared/definition"

export interface ConnectorRegistry {
  register(definition: AnyConnectorDefinition): Disposer
  get(connectorId: string): AnyConnectorDefinition | undefined
  catalog(): readonly CatalogItem[]
  list(): readonly AnyConnectorDefinition[]
  generation(): number
}

export interface ConnectorRegistryDeps {
  readonly onChange: () => void
}

export function createConnectorRegistry(deps: ConnectorRegistryDeps): ConnectorRegistry {
  const definitions = new Map<string, AnyConnectorDefinition>()
  let changeCount = 0
  return {
    register(definition) {
      const problem = definitionProblem(definition)
      if (problem !== undefined) throw new Error(`connector-hub: ${problem}`)
      if (definitions.has(definition.id)) {
        throw new Error(`connector-hub: connector "${definition.id}" is already registered`)
      }
      definitions.set(definition.id, definition)
      changeCount++
      deps.onChange()
      let disposed = false
      return () => {
        if (disposed) return
        disposed = true
        if (definitions.get(definition.id) !== definition) return
        definitions.delete(definition.id)
        changeCount++
        deps.onChange()
      }
    },
    get(connectorId) {
      return definitions.get(connectorId)
    },
    list() {
      return [...definitions.values()]
    },
    catalog() {
      return [...definitions.values()].map((definition) => ({
        id: definition.id,
        name: definition.name,
        description: definition.description,
        icon: definition.icon,
      }))
    },
    generation() {
      return changeCount
    },
  }
}
