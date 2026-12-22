import type {
  SenderMatch,
  SenderPolicyView,
  SenderRuleChange,
  SendersSnapshot,
  SenderUnknown,
} from "./senders"

export const SENDERS_REMOTE_PACKAGE = "@loutres/dsh-connectors-default"

export const SENDERS_REMOTE_JSON_TYPE = `${SENDERS_REMOTE_PACKAGE}/json`

export const SENDERS_REMOTE = "connectorDefaultSenders"

export const WEB_SURFACE = { surface: "web" } as const

export interface SendersRemoteApi {
  watch(signal?: AbortSignal): AsyncIterable<SendersSnapshot>
  setUnknown(connectionId: string, unknown: SenderUnknown): Promise<SenderPolicyView>
  putRules(connectionId: string, rules: readonly SenderRuleChange[]): Promise<SenderPolicyView>
  removeRule(connectionId: string, match: SenderMatch): Promise<SenderPolicyView>
}

export interface SendersRemoteMethod {
  readonly method: keyof SendersRemoteApi
  readonly parameters: readonly string[]
  readonly stream?: true
}

export const SENDERS_REMOTE_METHODS: readonly SendersRemoteMethod[] = [
  { method: "watch", parameters: [], stream: true },
  { method: "setUnknown", parameters: ["connectionId", "unknown"] },
  { method: "putRules", parameters: ["connectionId", "rules"] },
  { method: "removeRule", parameters: ["connectionId", "match"] },
]

export const sendersEndpointId = (method: string): string =>
  `${SENDERS_REMOTE_PACKAGE}#${SENDERS_REMOTE}/${method}`
