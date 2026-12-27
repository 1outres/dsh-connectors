import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import { connectionOf } from "../../mail/library"
import type { CloudflareClient } from "./cloudflare/client"

export interface CloudflareAccess {
  readonly tokenId: string
  readonly client: CloudflareClient
}

export type CloudflareRun = ConnectorRun<CloudflareAccess, undefined>

export const accessOf = (run: CloudflareRun): CloudflareAccess => connectionOf(run).access
