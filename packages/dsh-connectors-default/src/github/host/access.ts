import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import { connectionOf } from "../../mail/library"
import type { GitHubClient } from "./github/client"
import type { GitHubLogs } from "./github/downloads"

export interface GitHubIdentity {
  readonly userId: number
}

export interface GitHubAccess {
  readonly server: string
  readonly login: string
  readonly client: GitHubClient
  readonly logs: GitHubLogs
}

export type GitHubRun = ConnectorRun<GitHubAccess, undefined>

export const subjectOf = (userId: number): string => String(userId)

export function identityOf(subject: string): GitHubIdentity {
  if (!/^\d+$/.test(subject)) {
    throw new Error(`the account "${subject}" is not a GitHub user id`)
  }
  return { userId: Number(subject) }
}

export const accessOf = (run: GitHubRun): GitHubAccess => connectionOf(run).access
