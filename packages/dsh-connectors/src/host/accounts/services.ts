import type {
  AnyConnectorDefinition,
  ConnectionServiceView,
  ConnectorAccountRule,
} from "../../contract"
import type { ConnectionProviders } from "./providers"

export interface ConnectionServices {
  of(provider: string): readonly ConnectionServiceView[]
}

function scopesOf(rule: ConnectorAccountRule): readonly string[] {
  switch (rule.kind) {
    case "oauth":
      return [...rule.scopes]
    case "managed":
    case "credential":
    case "secret":
      return []
  }
}

export function createConnectionServices(
  catalog: { list(): readonly AnyConnectorDefinition[] },
  providers: Pick<ConnectionProviders, "get">,
): ConnectionServices {
  return {
    of(provider) {
      const entry = providers.get(provider)
      if (entry === undefined) return []
      const found = new Map<string, ConnectionServiceView>()
      for (const connector of catalog.list()) {
        const rule = connector.accounts
        if (rule?.provider !== provider || rule.kind !== entry.kind) continue
        found.set(connector.id, {
          connectorId: connector.id,
          name: connector.name.en,
          scopes: scopesOf(rule),
        })
      }
      for (const connectorId of entry.services ?? []) {
        if (found.has(connectorId)) continue
        found.set(connectorId, { connectorId, name: connectorId, scopes: [] })
      }
      return [...found.values()]
    },
  }
}
