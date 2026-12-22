import { CONTRACT_VERSION, type ConnectorHub, type Disposer } from "../contract"
import { createConnectorRegistry } from "./connectors"
import { createDefinitionResolver } from "./definitions"
import { createConnectorEntries } from "./entries"
import { createTargetKindRegistry } from "./kinds"
import { createWriteQueue } from "./queue"
import type { ConnectorRepository } from "./repository"
import { createSourceRegistry } from "./sources"

export interface ConnectorHubDeps {
  readonly repository: ConnectorRepository
  readonly newId: () => string
  readonly now: () => number
}

export interface ConnectorHubRuntime {
  readonly hub: ConnectorHub
  dispose(): Promise<void>
}

export function createConnectorHub(deps: ConnectorHubDeps): ConnectorHubRuntime {
  const queue = createWriteQueue()
  const listeners = new Set<() => void>()
  const notify = (): void => {
    for (const listener of [...listeners]) listener()
  }
  const subscribe = (listener: () => void): Disposer => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  const connectors = createConnectorRegistry({ onChange: notify })
  const sources = createSourceRegistry({
    repository: deps.repository,
    queue,
    onChange: notify,
  })
  const kinds = createTargetKindRegistry({
    repository: deps.repository,
    queue,
    onChange: notify,
  })
  const definitions = createDefinitionResolver({
    sources,
    connectors,
    repository: deps.repository,
  })
  const entries = createConnectorEntries({
    repository: deps.repository,
    queue,
    sources,
    connectors,
    kinds,
    definitions,
    newId: deps.newId,
    now: deps.now,
    onChange: notify,
    subscribe,
  })
  const hub: ConnectorHub = {
    contract: CONTRACT_VERSION,
    registerConnector: (definition) => connectors.register(definition),
    registerSource: (source) => sources.register(source),
    registerTargetKind: (kind) => kinds.register(kind),
    catalog: () => connectors.catalog(),
    sources: () => sources.list(),
    targets: () => kinds.targets(),
    entries,
  }
  return {
    hub,
    async dispose() {
      await queue.idle()
      kinds.disposeAll()
      listeners.clear()
    },
  }
}
