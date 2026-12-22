import type {
  ConnectionMethod,
  ConnectionStatus,
  ConnectorAccountRule,
} from "../contract/connections"

export interface ConnectionRuleFacts {
  readonly provider: string
  readonly method: ConnectionMethod
  readonly status: ConnectionStatus
  readonly grantedScopes?: readonly string[]
}

export function connectionRuleProblem(
  rule: ConnectorAccountRule,
  facts: ConnectionRuleFacts,
): string | undefined {
  if (facts.provider !== rule.provider) {
    return `the connection belongs to the provider "${facts.provider}", not to "${rule.provider}"`
  }
  if (facts.method !== rule.kind) {
    return `the connection is not a ${rule.kind} connection`
  }
  if (rule.kind === "oauth") {
    const granted = facts.grantedScopes ?? []
    if (!rule.scopes.every((scope) => granted.includes(scope))) {
      return "the account has not granted the scopes this connector needs"
    }
  }
  return undefined
}

export function connectionUsable(rule: ConnectorAccountRule, facts: ConnectionRuleFacts): boolean {
  if (facts.status !== "active") return false
  return connectionRuleProblem(rule, facts) === undefined
}
