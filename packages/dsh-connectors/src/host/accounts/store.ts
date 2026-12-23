import type {
  ConnectionInfo,
  ConnectionStatus,
  OAuthClientAuthMethod,
} from "../../contract/connections"
import type { ConnectorText } from "../../contract/json"
import type { WriteQueue } from "../queue"
import type { ConnectorTable } from "../repository"
import type { ClientRecord, ConnectionRecord, RemovalRecord } from "./domain"
import { type AccountIdentity, recordIdentity, sameIdentity } from "./identity"
import { messageOf } from "./texts"

export function connectionInfo(record: ConnectionRecord): ConnectionInfo {
  const { authority, ...info } = record
  return { ...info, method: authority.kind }
}

export interface ConnectionStoreDeps {
  readonly queue: WriteQueue
  connections: ConnectorTable<ConnectionRecord>
  clients: ConnectorTable<ClientRecord>
  pendingRemovals: ConnectorTable<RemovalRecord>
  now(): number
}

export interface ConnectionStore {
  get(connectionId: string): ConnectionRecord | undefined
  list(): readonly ConnectionRecord[]
  byAccount(identity: AccountIdentity): ConnectionRecord | undefined
  put(record: ConnectionRecord): Promise<void>
  importConnection(
    record: ConnectionRecord,
    writeSecret: () => Promise<void>,
    removeSecret: () => Promise<void>,
  ): Promise<boolean>
  importClient(record: ClientRecord, writeSecret: () => Promise<void>): Promise<boolean>
  setStatus(
    connectionId: string,
    status: ConnectionStatus,
    reason?: ConnectorText,
    opened?: OpenedRecord,
  ): Promise<void>
  rename(connectionId: string, label: string): Promise<ConnectionRecord>
  remove(connectionId: string): Promise<void>
  client(provider: string): ClientRecord | undefined
  setClient(provider: string, client: ClientEntry | undefined): Promise<void>
  removals(): readonly RemovalRecord[]
  putRemoval(record: RemovalRecord): Promise<void>
  dropRemoval(connectionId: string): Promise<void>
  subscribe(listener: () => void): () => void
}

export interface OpenedRecord {
  readonly authorizedAt: number
}

export interface ClientEntry {
  readonly clientId: string
  readonly authMethod?: OAuthClientAuthMethod
}

const sameReason = (a: ConnectorText | undefined, b: ConnectorText | undefined) =>
  a?.en === b?.en && a?.ja === b?.ja

export function createConnectionStore(deps: ConnectionStoreDeps): ConnectionStore {
  const listeners = new Set<() => void>()
  let cachedAll: readonly ConnectionRecord[] | undefined
  const changed = () => {
    cachedAll = undefined
    for (const listener of [...listeners]) listener()
  }
  const write = async <T>(work: () => Promise<T>): Promise<T> => {
    const result = await deps.queue.run(work)
    changed()
    return result
  }
  const read = (connectionId: string) => deps.connections.get(connectionId)
  const all = (): readonly ConnectionRecord[] => {
    if (cachedAll === undefined) {
      cachedAll = [...deps.connections.entries()]
        .map(([, record]) => record)
        .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    }
    return cachedAll
  }
  const require = (connectionId: string) => {
    const record = read(connectionId)
    if (record === undefined) throw new Error(`no connection "${connectionId}"`)
    return record
  }

  return {
    get: read,
    list: all,
    byAccount: (identity) => all().find((record) => sameIdentity(recordIdentity(record), identity)),
    put: (record) =>
      write(async () => {
        await deps.connections.put(record.id, record)
      }),
    importConnection(record, writeSecret, removeSecret) {
      return write(async () => {
        if (deps.connections.get(record.id) !== undefined) return false
        await writeSecret()
        try {
          await deps.connections.put(record.id, record)
        } catch (error) {
          await removeSecret().catch((dropped: unknown) => {
            throw new Error(
              `${messageOf(error)}; its stored secret could not be removed either: ${messageOf(dropped)}`,
            )
          })
          throw error
        }
        return true
      })
    },
    importClient(record, writeSecret) {
      return write(async () => {
        if (deps.clients.get(record.provider) !== undefined) return false
        await writeSecret()
        await deps.clients.put(record.provider, record)
        return true
      })
    },
    setStatus(connectionId, status, reason, opened) {
      return write(async () => {
        const record = read(connectionId)
        if (record === undefined) return
        if (opened !== undefined && record.authorizedAt !== opened.authorizedAt) return
        if (record.status === status && sameReason(record.statusReason, reason)) return
        const { statusReason: _, ...rest } = record
        await deps.connections.put(connectionId, {
          ...rest,
          status,
          ...(reason === undefined ? {} : { statusReason: reason }),
        })
      })
    },
    async rename(connectionId, label) {
      let renamed: ConnectionRecord | undefined
      await write(async () => {
        renamed = { ...require(connectionId), label }
        await deps.connections.put(connectionId, renamed)
      })
      return renamed ?? require(connectionId)
    },
    remove(connectionId) {
      return write(async () => {
        await deps.connections.delete(connectionId)
      })
    },
    client: (provider) => deps.clients.get(provider),
    setClient(provider, client) {
      return write(async () => {
        if (client === undefined) await deps.clients.delete(provider)
        else {
          await deps.clients.put(provider, {
            provider,
            clientId: client.clientId,
            ...(client.authMethod === undefined ? {} : { authMethod: client.authMethod }),
            updatedAt: deps.now(),
          })
        }
      })
    },
    removals: () =>
      [...deps.pendingRemovals.entries()]
        .map(([, record]) => record)
        .sort((a, b) => a.since - b.since),
    putRemoval: (record) => write(() => deps.pendingRemovals.put(record.connectionId, record)),
    dropRemoval: (connectionId) =>
      write(async () => {
        await deps.pendingRemovals.delete(connectionId)
      }),
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
