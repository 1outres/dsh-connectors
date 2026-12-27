import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import { connectionOf } from "../../mail/library"
import type { MatrixClient } from "./matrix/client"
import type { Downloads } from "./matrix/downloads"

export interface MatrixAccess {
  readonly server: string
  readonly me: string
  readonly client: MatrixClient
  readonly downloads: Downloads
}

export type MatrixRun = ConnectorRun<MatrixAccess, undefined>

export const accessOf = (run: MatrixRun): MatrixAccess => connectionOf(run).access
