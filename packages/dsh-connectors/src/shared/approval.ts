import type { ConnectorText } from "../contract"
import { connectionName } from "./accounts"

export { connectionName }

export const MAY_ASK = "Before it runs, it may ask the user for approval."

export type ApprovalOutcome = "allowed-once" | "rejected" | "cancelled" | "unavailable"

type RefusalOutcome = Exclude<ApprovalOutcome, "allowed-once">

export function approvalReason(
  connectorName: string,
  account: string | undefined,
  title: string,
): string {
  return account === undefined
    ? `${connectorName}: ${title}`
    : `${connectorName} as ${account}: ${title}`
}

export function approvalDisplayReason(
  connectorName: ConnectorText,
  account: string | undefined,
  title: string,
): ConnectorText {
  const name = connectorName.en
  const localized = connectorName.ja ?? connectorName.en
  return {
    en: approvalReason(name, account, title),
    ja:
      account === undefined
        ? `${localized}: ${title}`
        : `${localized}（${account} として）: ${title}`,
  }
}

export function approvalRefusalText(toolName: string, outcome: RefusalOutcome): string {
  switch (outcome) {
    case "rejected":
      return `${toolName} did not run: it needs the user's approval, and the user did not give it. Approval prompts may be turned off in this session.`
    case "cancelled":
      return `${toolName} did not run: the question for the user's approval was withdrawn before they answered.`
    case "unavailable":
      return `${toolName} did not run: DeepSeek Harness could not ask the user for approval, and ${toolName} never runs without the user's approval.`
  }
}

export function approvalMissing(toolName: string): string {
  return `${toolName} needs the user's approval before it runs, but this DeepSeek Harness has no approval service, so it did not run.`
}

export function accountsDescription(definition: {
  readonly id: string
  readonly name: ConnectorText
}): string {
  return `List the ${definition.name.en} accounts you may act as, each with whether it can be used now. Every ${definition.id}_* tool takes one of them as "account".`
}
