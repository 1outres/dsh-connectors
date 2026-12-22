import type { OpenConnection, OpenedAccountConnection } from "./access"
import type { ConnectionStore } from "./store"

export const CONNECTION_OPEN_TIMEOUT_MS = 30_000

export interface ConnectionOpenerDeps {
  readonly store: Pick<ConnectionStore, "get">
  readonly open: OpenConnection
  deadline(ms: number): AbortSignal
}

export type ConnectionOpener = (
  connectionId: string,
  signal?: AbortSignal,
) => Promise<OpenedAccountConnection>

export function createConnectionOpener(deps: ConnectionOpenerDeps): ConnectionOpener {
  return async (connectionId, signal) => {
    const record = deps.store.get(connectionId)
    if (record === undefined) throw new Error("no such account")
    const timeout = deps.deadline(CONNECTION_OPEN_TIMEOUT_MS)
    return deps.open(record, signal === undefined ? timeout : AbortSignal.any([signal, timeout]))
  }
}
