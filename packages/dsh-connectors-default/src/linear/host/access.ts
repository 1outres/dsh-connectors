import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import type { LinearClient } from "./linear/client"

export interface LinearAccess {
  readonly viewerId: string
  readonly client: LinearClient
}

export type LinearRun = ConnectorRun<LinearAccess, undefined>

export function accessOf(run: LinearRun): LinearAccess {
  const connection = run.connection
  if (connection === undefined) throw new Error("this tool runs only as one of the accounts")
  return connection.access
}
