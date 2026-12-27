import type { ConnectorImports, ImportedPendingCall, PendingCallImportResult } from "../contract"
import { isVisible, sameTarget } from "../shared/entries"
import {
  importedApprovalTimeProblem,
  importedPendingCallProblem,
  pendingCallExpired,
  pendingCallTtlProblem,
} from "../shared/pending-imports"
import { sessionClassKnown } from "../shared/session-classes"
import { effectiveAccounts } from "../shared/values"
import type { DefinitionResolver } from "./definitions"
import type { TargetKindRegistry } from "./kinds"
import type { PendingCalls } from "./pending-calls"
import type { WriteQueue } from "./queue"
import type { ConnectorRepository } from "./repository"
import { compiledToolNamed } from "./tools"

export interface PendingCallImportsDeps {
  readonly repository: ConnectorRepository
  readonly queue: WriteQueue
  readonly kinds: TargetKindRegistry
  readonly definitions: DefinitionResolver
  readonly pending: PendingCalls
  readonly now: () => number
}

const refuse = (problem: string): PendingCallImportResult => ({
  ok: false,
  reason: { en: problem },
})

export function createPendingCallImport(
  deps: PendingCallImportsDeps,
): ConnectorImports["pendingCall"] {
  return (imported: ImportedPendingCall): Promise<PendingCallImportResult> =>
    deps.queue.run(async () => {
      const inputProblem = importedPendingCallProblem(imported)
      if (inputProblem !== undefined) return refuse(inputProblem)
      const target = imported.target
      const kind = deps.kinds.get(target.kind)
      if (kind === undefined) {
        return refuse(`target kind "${target.kind}" is not registered`)
      }
      if (kind.approval.kind !== "deferred") {
        return refuse(`target kind "${kind.id}" does not use deferred approvals`)
      }
      if (!kind.list().some((view) => sameTarget(view, target))) {
        return refuse(`target "${target.kind}/${target.id}" is not listed`)
      }
      const entry = deps.repository.entry(imported.entryId)
      if (entry === undefined) {
        return refuse(`the entry "${imported.entryId}" is not known`)
      }
      if (!isVisible(entry.scope, target)) {
        return refuse(
          `the entry "${entry.id}" is not visible to target "${target.kind}/${target.id}"`,
        )
      }
      const resolved = deps.definitions.resolve(entry)
      if (resolved.state !== "built") {
        return refuse(`the entry "${entry.id}" has no current definition`)
      }
      const tool = compiledToolNamed(resolved.definition, imported.toolName)
      if (tool === undefined) {
        return refuse(`the entry "${entry.id}" has no tool "${imported.toolName}"`)
      }
      if (resolved.definition.accounts === undefined) {
        if (imported.account !== undefined) {
          return refuse(
            `the entry "${entry.id}" has no accounts, and the imported call names "${imported.account}"`,
          )
        }
      } else if (imported.account === undefined) {
        return refuse(`the entry "${entry.id}" needs an account, and the imported call names none`)
      }
      if (imported.account !== undefined) {
        const accounts = effectiveAccounts(entry.base, deps.repository.override(target, entry.id))
        if (!accounts.includes(imported.account)) {
          return refuse(
            `the account "${imported.account}" is not assigned to the entry "${entry.id}" in "${target.kind}/${target.id}"`,
          )
        }
      }
      if (
        imported.sessionClass !== undefined &&
        !sessionClassKnown(kind.sessionClasses, imported.sessionClass)
      ) {
        return refuse(`target kind "${kind.id}" has no session class "${imported.sessionClass}"`)
      }
      const ttlProblem = pendingCallTtlProblem(imported.ttlMs)
      if (ttlProblem !== undefined) return refuse(ttlProblem)
      const now = deps.now()
      if (pendingCallExpired(imported.createdAt, imported.ttlMs, now)) {
        return refuse("the approval has expired")
      }
      if (imported.approvedAt !== undefined) {
        const approvalProblem = importedApprovalTimeProblem(
          imported.createdAt,
          imported.approvedAt,
          now,
        )
        if (approvalProblem !== undefined) return refuse(approvalProblem)
      }
      const record = await deps.pending.create({
        target: { kind: target.kind, id: target.id },
        entryId: entry.id,
        toolName: imported.toolName,
        args: imported.args,
        ...(imported.account === undefined ? {} : { account: imported.account }),
        preview: imported.preview,
        ...(imported.snapshot === undefined ? {} : { snapshot: imported.snapshot }),
        ...(imported.sessionId === undefined ? {} : { sessionId: imported.sessionId }),
        ...(imported.sessionClass === undefined ? {} : { sessionClass: imported.sessionClass }),
        waitMs: tool.waitMs,
        ttlMs: imported.ttlMs,
        createdAt: imported.createdAt,
        ...(imported.approvedAt === undefined ? {} : { approvedAt: imported.approvedAt }),
      })
      return { ok: true, token: { value: record.token } }
    })
}
