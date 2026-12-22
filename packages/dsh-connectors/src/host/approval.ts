import type { ConnectorJson, ConnectorPreview, ConnectorText } from "../contract"
import {
  type ApprovalOutcome,
  approvalDisplayReason,
  approvalMissing,
  approvalReason,
  approvalRefusalText,
} from "../shared/approval"
import { previewProblem } from "../shared/preview"
import type { ApprovalAsks } from "./approval-asks"

export interface InlineApprovalRequest {
  readonly sessionId: string
  readonly toolName: string
  readonly reason: string
  readonly displayReason: ConnectorText
  readonly signal: AbortSignal
}

export interface InlineApprovals {
  request(request: InlineApprovalRequest): Promise<ApprovalOutcome>
}

export interface InlineAskDeps {
  readonly approvals: InlineApprovals | undefined
  readonly asks: ApprovalAsks
  readonly newId: () => string
  readonly now: () => number
  readonly log: (message: string) => void
}

export interface InlineAskRequest {
  readonly toolName: string
  readonly connectorName: ConnectorText
  readonly account?: string
  readonly args: ConnectorJson
  readonly sessionId: string
  readonly signal: AbortSignal
  readSnapshot(): Promise<ConnectorJson | undefined>
  preview(args: ConnectorJson, snapshot: ConnectorJson | undefined): unknown
}

export type InlineAskResult =
  | {
      readonly kind: "allowed"
      readonly approvedAt: number
      readonly snapshot: ConnectorJson | undefined
    }
  | {
      readonly kind: "not-run"
      readonly reason: "rejected" | "cancelled" | "unavailable"
      readonly text: string
      readonly data: ConnectorJson
    }

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export async function askInline(
  deps: InlineAskDeps,
  request: InlineAskRequest,
): Promise<InlineAskResult> {
  if (deps.approvals === undefined) throw new Error(approvalMissing(request.toolName))
  let snapshot: ConnectorJson | undefined
  try {
    snapshot = await request.readSnapshot()
  } catch (error) {
    throw new Error(
      `${request.toolName} could not read what this call concerns: ${messageOf(error)}`,
    )
  }
  let described: unknown
  try {
    described = request.preview(request.args, snapshot)
  } catch (error) {
    throw new Error(`${request.toolName} could not describe this call: ${messageOf(error)}`)
  }
  const problem = previewProblem(described)
  if (problem !== undefined) throw new Error(`${request.toolName}: ${problem}`)
  const preview = described as ConnectorPreview
  const actionId = deps.newId()
  const reason = approvalReason(request.connectorName.en, request.account, preview.title)
  const displayReason = approvalDisplayReason(request.connectorName, request.account, preview.title)
  let outcome: ApprovalOutcome
  const closeAsk = deps.asks.open({
    toolName: request.toolName,
    args: request.args,
    connector: request.connectorName,
    ...(request.account === undefined ? {} : { account: request.account }),
    title: preview.title,
    fields: preview.fields.map((field) => ({ label: field.label, value: field.value })),
    ...(preview.body === undefined ? {} : { body: preview.body }),
  })
  try {
    outcome = await deps.approvals.request({
      sessionId: request.sessionId,
      toolName: request.toolName,
      reason,
      displayReason,
      signal: request.signal,
    })
  } catch (error) {
    const problem = messageOf(error)
    deps.log(
      `connector-hub: connector approval "${actionId}" asked for ${request.toolName}: ${reason}. The question failed: ${problem}.`,
    )
    throw new Error(`${request.toolName} could not ask the user for approval: ${problem}`)
  } finally {
    closeAsk()
  }
  deps.log(
    `connector-hub: connector approval "${actionId}" asked for ${request.toolName} in session ${request.sessionId}: ${reason}. The answer was ${outcome}.`,
  )
  if (outcome === "allowed-once") {
    return { kind: "allowed", approvedAt: deps.now(), snapshot }
  }
  return {
    kind: "not-run",
    reason: outcome,
    text: approvalRefusalText(request.toolName, outcome),
    data: { status: "not-run", reason: outcome },
  }
}
