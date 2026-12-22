import type { ConnectionStatus } from "../contract/connections"
import type { ConnectorText } from "../contract/json"
import type { ManagedAccountState } from "../contract/providers"

export function connectionStatusOf(
  state: ManagedAccountState,
  providerName: string,
): { readonly status: ConnectionStatus; readonly reason?: ConnectorText } {
  switch (state.kind) {
    case "active":
      return { status: "active" }
    case "signed-out":
      return { status: "needs-reauth", reason: { en: state.reason } }
    case "missing":
      return { status: "revoked", reason: { en: `${providerName} no longer has this account` } }
    case "failing":
      return { status: "error", reason: { en: state.reason } }
  }
}
