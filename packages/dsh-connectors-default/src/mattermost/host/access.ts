import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import { connectionOf } from "../../mail/library"
import type { MattermostClient } from "./mattermost/client"

export interface MattermostIdentity {
  readonly id: string
  readonly username?: string
}

export interface MattermostAccess {
  readonly server: string
  readonly me: MattermostIdentity
  readonly client: MattermostClient
}

export type MattermostRun = ConnectorRun<MattermostAccess, undefined>

export function subjectOf(userId: string): string {
  return userId
}

export function identityOf(subject: string, username?: string): MattermostIdentity {
  if (subject === "") throw new Error("the account has no Mattermost user id")
  return { id: subject, ...(username === undefined ? {} : { username }) }
}

export const accessOf = (run: MattermostRun): MattermostAccess => connectionOf(run).access
