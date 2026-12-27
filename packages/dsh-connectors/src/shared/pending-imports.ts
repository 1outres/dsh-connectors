import { type ImportedPendingCall, MAX_ASK_TTL_MS } from "../contract"
import { isConnectorJson } from "./json"
import { previewProblem } from "./preview"

const wholeNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0

const text = (value: unknown): value is string => typeof value === "string" && value !== ""

export function importedPendingCallProblem(imported: ImportedPendingCall): string | undefined {
  const target = imported.target as unknown
  if (typeof target !== "object" || target === null || Array.isArray(target)) {
    return "the target must be an object with a kind and an id"
  }
  const targetRef = target as { readonly kind?: unknown; readonly id?: unknown }
  if (!text(targetRef.kind) || !text(targetRef.id)) {
    return "the target must have a kind and an id"
  }
  if (!text(imported.entryId)) return "the entry id must be text"
  if (!text(imported.toolName)) return "the tool name must be text"
  if (!isConnectorJson(imported.args)) return "the arguments of the call must be JSON"
  if (imported.account !== undefined && !text(imported.account)) {
    return "the account must be text"
  }
  const preview = previewProblem(imported.preview)
  if (preview !== undefined) return preview
  if (imported.snapshot !== undefined && !isConnectorJson(imported.snapshot)) {
    return "the snapshot of the call must be JSON"
  }
  if (imported.sessionId !== undefined && !text(imported.sessionId)) {
    return "the session id must be text"
  }
  if (imported.sessionClass !== undefined && !text(imported.sessionClass)) {
    return "the session class must be text"
  }
  if (!wholeNumber(imported.createdAt)) {
    return "createdAt must be a non-negative whole number"
  }
  if (imported.approvedAt !== undefined && !wholeNumber(imported.approvedAt)) {
    return "approvedAt must be a non-negative whole number"
  }
  return undefined
}

export function pendingCallTtlProblem(ttlMs: number): string | undefined {
  if (
    typeof ttlMs !== "number" ||
    !Number.isSafeInteger(ttlMs) ||
    ttlMs <= 0 ||
    ttlMs > MAX_ASK_TTL_MS
  ) {
    return `ttlMs must be an integer from 1 to ${MAX_ASK_TTL_MS}`
  }
  return undefined
}

export function pendingCallExpired(createdAt: number, ttlMs: number, now: number): boolean {
  return now >= createdAt + ttlMs
}

export function importedApprovalTimeProblem(
  createdAt: number,
  approvedAt: number,
  now: number,
): string | undefined {
  if (approvedAt < createdAt) return "approvedAt cannot be before createdAt"
  if (approvedAt > now) return "approvedAt cannot be later than now"
  return undefined
}

export function approvedCallTime(
  importedApprovedAt: number | undefined,
  decisionAt: number,
): number {
  return importedApprovedAt ?? decisionAt
}
