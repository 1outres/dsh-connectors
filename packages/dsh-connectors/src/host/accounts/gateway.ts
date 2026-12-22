import type { ConnectorAccountRule } from "../../contract"
import { connectionRuleProblem, connectionUsable } from "../../shared/accounts-rule"
import type { ConnectionGateway } from "../connection-gateway"
import type { ConnectionOpener } from "./open"
import type { ConnectionStore } from "./store"
import { connectionInfo } from "./store"
import { messageOf } from "./texts"

export interface ConnectionGatewayDeps {
  readonly store: Pick<ConnectionStore, "get" | "subscribe">
  readonly open: ConnectionOpener
}

export function createConnectionGateway(deps: ConnectionGatewayDeps): ConnectionGateway {
  const factsOf = (connectionId: string) => {
    const record = deps.store.get(connectionId)
    if (record === undefined) return undefined
    return {
      provider: record.provider,
      method: record.authority.kind,
      status: record.status,
      ...(record.authority.kind === "oauth"
        ? { grantedScopes: record.authority.grantedScopes }
        : {}),
    }
  }
  return {
    info(connectionId) {
      const record = deps.store.get(connectionId)
      return record === undefined ? undefined : connectionInfo(record)
    },
    usable(rule: ConnectorAccountRule, connectionIds: readonly string[]): readonly string[] {
      return connectionIds.filter((connectionId) => {
        const facts = factsOf(connectionId)
        return facts !== undefined && connectionUsable(rule, facts)
      })
    },
    async open(connectionId, rule, signal) {
      const facts = factsOf(connectionId)
      if (facts === undefined) {
        return { ok: false, reason: { en: `no such account "${connectionId}"` } }
      }
      const problem = connectionRuleProblem(rule, facts)
      if (problem !== undefined) return { ok: false, reason: { en: problem } }
      try {
        const opened = await deps.open(connectionId, signal)
        return { ok: true, connection: opened.connection, release: opened.release }
      } catch (error) {
        return { ok: false, reason: { en: messageOf(error) } }
      }
    },
    subscribe: (listener) => deps.store.subscribe(listener),
  }
}
