import type { ConnectorJson, ConnectorPreview, TargetRef } from "../contract"
import type { PendingCallRecord } from "./domain"
import type { ConnectorRepository } from "./repository"

export interface NewPendingCall {
  readonly target: TargetRef
  readonly entryId: string
  readonly toolName: string
  readonly args: ConnectorJson
  readonly account?: string
  readonly preview: ConnectorPreview
  readonly snapshot?: ConnectorJson
  readonly sessionId?: string
  readonly sessionClass?: string
  readonly waitMs: number
  readonly ttlMs: number
  readonly createdAt?: number
  readonly approvedAt?: number
}

export interface PendingCalls {
  create(input: NewPendingCall): Promise<PendingCallRecord>
  get(token: string): PendingCallRecord | undefined
  put(record: PendingCallRecord): Promise<void>
  delete(token: string): Promise<void>
  deleteEntry(entryId: string): Promise<void>
  deleteTarget(target: TargetRef): Promise<void>
}

export interface PendingCallsDeps {
  readonly repository: ConnectorRepository
  readonly newId: () => string
  readonly now: () => number
}

export function createPendingCalls(deps: PendingCallsDeps): PendingCalls {
  return {
    async create(input) {
      const token = deps.newId()
      if (deps.repository.pendingCall(token) !== undefined) {
        throw new Error("connector-hub: the new approval token is already in use")
      }
      const record: PendingCallRecord = {
        token,
        target: { kind: input.target.kind, id: input.target.id },
        entryId: input.entryId,
        toolName: input.toolName,
        args: input.args,
        ...(input.account === undefined ? {} : { account: input.account }),
        preview: input.preview,
        ...(input.snapshot === undefined ? {} : { snapshot: input.snapshot }),
        ...(input.sessionId === undefined ? {} : { sessionId: input.sessionId }),
        ...(input.sessionClass === undefined ? {} : { sessionClass: input.sessionClass }),
        waitMs: input.waitMs,
        ttlMs: input.ttlMs,
        createdAt: input.createdAt ?? deps.now(),
        ...(input.approvedAt === undefined ? {} : { approvedAt: input.approvedAt }),
      }
      await deps.repository.putPendingCall(record)
      return record
    },
    get(token) {
      return deps.repository.pendingCall(token)
    },
    put(record) {
      return deps.repository.putPendingCall(record)
    },
    delete(token) {
      return deps.repository.deletePendingCall(token)
    },
    deleteEntry(entryId) {
      return deps.repository.deletePendingCallsOfEntry(entryId)
    },
    deleteTarget(target) {
      return deps.repository.deletePendingCallsOfTarget(target)
    },
  }
}
