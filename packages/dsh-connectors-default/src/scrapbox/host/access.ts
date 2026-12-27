import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import { connectionOf } from "../../mail/library"
import type { ScrapboxClient } from "./scrapbox/client"

export interface ScrapboxIdentity {
  readonly id: string
}

export interface ScrapboxAccess {
  readonly server: string
  readonly me: ScrapboxIdentity
  readonly client: ScrapboxClient
}

export type ScrapboxRun = ConnectorRun<ScrapboxAccess, undefined>

export interface ScrapboxConnectorDeps {
  readonly newLineId: () => string
}

export const subjectOf = (me: ScrapboxIdentity): string => me.id

export function identityOf(subject: string): ScrapboxIdentity {
  if (subject === "") throw new Error("the account has no Cosense user id")
  return { id: subject }
}

export const accessOf = (run: ScrapboxRun): ScrapboxAccess => connectionOf(run).access
