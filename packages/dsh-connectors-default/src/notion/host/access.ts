import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import { connectionOf } from "../../mail/library"
import type { NotionClient } from "./notion/client"

export interface NotionAccess {
  readonly me: string
  readonly client: NotionClient
}

export type NotionRun = ConnectorRun<NotionAccess, undefined>

export const accessOf = (run: NotionRun): NotionAccess => connectionOf(run).access
