import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import { connectionOf } from "../../mail/library"
import type { LettuceMeetClient } from "./lettucemeet/client"

export interface LettuceMeetAccess {
  readonly me: string
  readonly name: string
  readonly client: LettuceMeetClient
}

export type LettuceMeetRun = ConnectorRun<LettuceMeetAccess, undefined>

export const accessOf = (run: LettuceMeetRun): LettuceMeetAccess => connectionOf(run).access
