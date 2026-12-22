import {
  type AnyConnectorDefinition,
  CONTRACT_VERSION,
  type ConnectorHub,
  type Disposer,
} from "../contract"
import type { ConnectionAccountsRuntime } from "./accounts/accounts"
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
  readonly connections: (
    connectors: () => readonly AnyConnectorDefinition[],
  ) => ConnectionAccountsRuntime
}

export interface ConnectorHubRuntime {
  readonly hub: ConnectorHub
  readonly connections: ConnectionAccountsRuntime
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
  const connections = deps.connections(() => connectors.list())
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
    registerProvider: (provider) => connections.providers.register(provider),
    registerSource: (source) => sources.register(source),
    registerTargetKind: (kind) => kinds.register(kind),
    catalog: () => connectors.catalog(),
    sources: () => sources.list(),
    targets: () => kinds.targets(),
    entries,
    accounts: connections.accounts,
  }
  return {
    hub,
    connections,
    async dispose() {
      await queue.idle()
      await connections.dispose()
      kinds.disposeAll()
      listeners.clear()
    },
  }
}
