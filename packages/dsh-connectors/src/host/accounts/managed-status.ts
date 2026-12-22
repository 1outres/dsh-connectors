import type { ConnectionStatus } from "../../contract/connections"
import type { ConnectorText } from "../../contract/json"
import type {
  ConnectionProvider,
  ManagedAccountState,
  ManagedConnectionProvider,
} from "../../contract/providers"
import { connectionStatusOf } from "../../shared/accounts-managed"
import type { ConnectionRecord } from "./domain"
import type { ConnectionProviders } from "./providers"
import type { ConnectionStore } from "./store"
import { messageOf } from "./texts"

export interface ManagedStatusDeps {
  providers: Pick<ConnectionProviders, "list" | "subscribe">
  store: Pick<ConnectionStore, "list" | "setStatus">
  warn(message: string): void
}

export interface ManagedStatus {
  start(): () => void
  subscribeReadiness(listener: (providerId: string) => void): () => void
}

interface Watched {
  readonly provider: ManagedConnectionProvider<unknown>
  readonly offs: readonly (() => void)[]
}

const isManaged = (provider: ConnectionProvider): provider is ManagedConnectionProvider<unknown> =>
  provider.kind === "managed"

export function createManagedStatus(deps: ManagedStatusDeps): ManagedStatus {
  const watched = new Map<string, Watched>()
  const listeners = new Set<(providerId: string) => void>()
  const changed = (providerId: string) => {
    for (const listener of [...listeners]) listener(providerId)
  }
  const records = (provider: ManagedConnectionProvider<unknown>, subject?: string) =>
    deps.store
      .list()
      .filter(
        (record) =>
          record.provider === provider.id &&
          record.authority.kind === "managed" &&
          (subject === undefined || record.account.subject === subject),
      )
  const write = (provider: ManagedConnectionProvider<unknown>, record: ConnectionRecord) => {
    let state: ManagedAccountState
    try {
      state = provider.accounts.read(record.account.subject)
    } catch (error) {
      deps.warn(
        `connector-hub: could not read the state of connection "${record.id}" at ${provider.name}: ${messageOf(error)}`,
      )
      return
    }
    const { status, reason } = connectionStatusOf(state, provider.name)
    deps.store.setStatus(record.id, status, reason).catch((error: unknown) => {
      deps.warn(
        `connector-hub: could not save the status of connection "${record.id}": ${messageOf(error)}`,
      )
    })
  }
  const reconcile = (provider: ManagedConnectionProvider<unknown>, subject?: string) => {
    if (provider.readiness.read().state !== "ready") return
    for (const record of records(provider, subject)) write(provider, record)
  }
  const sync = () => {
    const current = new Map(
      deps.providers
        .list()
        .filter(isManaged)
        .map((provider) => [provider.id, provider]),
    )
    const touched: string[] = []
    for (const [id, entry] of [...watched]) {
      if (current.get(id) === entry.provider) continue
      for (const off of entry.offs) off()
      watched.delete(id)
      touched.push(id)
    }
    for (const [id, provider] of current) {
      if (watched.has(id)) continue
      watched.set(id, {
        provider,
        offs: [
          provider.readiness.subscribe(() => {
            reconcile(provider)
            changed(id)
          }),
          provider.accounts.subscribe((subject) => reconcile(provider, subject)),
        ],
      })
      reconcile(provider)
      touched.push(id)
    }
    for (const id of new Set(touched)) changed(id)
  }
  return {
    start() {
      const off = deps.providers.subscribe(sync)
      sync()
      return () => {
        off()
        for (const entry of watched.values()) for (const unsubscribe of entry.offs) unsubscribe()
        watched.clear()
      }
    },
    subscribeReadiness(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type { ConnectionStatus, ConnectorText }
