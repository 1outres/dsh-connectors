import type { ConnectorJson, ConnectorRun, OAuthAccess } from "@loutres/dsh-connectors/contract"
import { connectorTools } from "@loutres/dsh-connectors/contract"
import type { SenderAccess, SenderPolicyAccess } from "../shared/source"

export function toolsFor<H = OAuthAccess>() {
  return connectorTools<H, undefined>()
}

export function connectionOf<H>(run: ConnectorRun<H, undefined>) {
  const connection = run.connection
  if (connection === undefined) throw new Error("this tool runs only as one of the accounts")
  return connection
}

export function accountEmail<H>(run: ConnectorRun<H, undefined>): string {
  const email = connectionOf(run).info.account.email
  if (email === undefined) throw new Error("the account has no email address")
  return email
}

export function sendersOf<H>(
  senders: SenderPolicyAccess,
  run: ConnectorRun<H, undefined>,
): SenderAccess {
  return senders.senders(connectionOf(run).info.id)
}

export type JsonOf<T> = T extends ConnectorJson ? T : never
