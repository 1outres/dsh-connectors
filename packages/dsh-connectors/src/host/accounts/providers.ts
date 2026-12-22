import type { ConnectionProvider } from "../../contract"
import type { Disposer } from "../../contract/json"
import { providerProblem } from "../../shared/accounts-provider"

export interface ConnectionProviders {
  register(provider: ConnectionProvider): Disposer
  get(providerId: string): ConnectionProvider | undefined
  list(): readonly ConnectionProvider[]
  subscribe(listener: () => void): () => void
}

export function createConnectionProviders(): ConnectionProviders {
  const entries = new Map<string, ConnectionProvider>()
  const listeners = new Set<() => void>()
  const publish = () => {
    for (const listener of [...listeners]) listener()
  }
  return {
    register(provider) {
      const problem = providerProblem(provider)
      if (problem !== undefined) throw new Error(`connector-hub: ${problem}`)
      if (entries.has(provider.id)) {
        throw new Error(`connector-hub: provider "${provider.id}" is already registered`)
      }
      entries.set(provider.id, provider)
      publish()
      return () => {
        if (entries.get(provider.id) !== provider) return
        entries.delete(provider.id)
        publish()
      }
    },
    get: (providerId) => entries.get(providerId),
    list: () => [...entries.values()],
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
