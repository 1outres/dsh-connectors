import {
  type ApprovalToken,
  type ApprovedRun,
  CONNECTOR_ID,
  type Disposer,
  type TargetKind,
  type TargetKindHandle,
  type TargetRef,
  type TargetSurfaceView,
  type TargetView,
  type ToolOutcome,
} from "../contract"
import { sameTarget } from "../shared/entries"
import { sessionClassProblem } from "../shared/session-classes"
import type { ConnectorAttachments } from "./attachments"
import type { ConsentStore } from "./consents"
import type { PendingCalls } from "./pending-calls"
import type { WriteQueue } from "./queue"
import type { ConnectorRepository } from "./repository"

export interface TargetKindOperations {
  surface(kind: TargetKind, target: TargetRef): TargetSurfaceView
  runApproved(kind: TargetKind, run: ApprovedRun): Promise<ToolOutcome>
}

export interface TargetKindRegistry {
  register(kind: TargetKind): TargetKindHandle
  get(kindId: string): TargetKind | undefined
  list(): readonly TargetKind[]
  targets(): readonly TargetView[]
  disposeAll(): void
}

export interface TargetKindRegistryDeps {
  readonly repository: ConnectorRepository
  readonly queue: WriteQueue
  readonly onChange: () => void
  readonly consents: ConsentStore
  readonly pending: PendingCalls
  readonly attachments: ConnectorAttachments
  readonly operations: TargetKindOperations
  readonly warn: (message: string) => void
}

interface KindRecord {
  readonly kind: TargetKind
  unsubscribe: Disposer | undefined
  targets: readonly TargetView[]
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createTargetKindRegistry(deps: TargetKindRegistryDeps): TargetKindRegistry {
  const records = new Map<string, KindRecord>()

  const cleanupTarget = (target: TargetRef): Promise<void> =>
    deps.queue.run(async () => {
      const entries = deps.repository
        .entries()
        .filter((entry) => entry.scope.kind === "target" && sameTarget(entry.scope.target, target))
      for (const entry of entries) {
        await deps.repository.deleteEntry(entry.id)
        await deps.repository.deleteState(entry.id)
        await deps.repository.deleteOverridesOfEntry(entry.id)
        await deps.consents.revoke(entry.id)
        await deps.pending.deleteEntry(entry.id)
        await deps.attachments.releaseEntry(entry.id)
      }
      await deps.repository.deleteOverridesOfTarget(target)
      await deps.pending.deleteTarget(target)
      await deps.attachments.releaseTarget(target)
      deps.onChange()
    })

  const sweep = (record: KindRecord): void => {
    const next = record.kind.list()
    for (const previous of record.targets) {
      if (next.some((candidate) => sameTarget(candidate, previous))) continue
      void cleanupTarget(previous).catch((error: unknown) => {
        deps.warn(
          `connector-hub: could not remove the data of target "${previous.kind}/${previous.id}": ${messageOf(error)}`,
        )
      })
    }
    record.targets = next
  }

  return {
    register(kind) {
      if (typeof kind.id !== "string" || !CONNECTOR_ID.test(kind.id)) {
        throw new Error(
          `connector-hub: target kind id "${String(kind.id)}" must be lower-case letters, digits and _, starting with a letter, at most 32 characters`,
        )
      }
      if (records.has(kind.id)) {
        throw new Error(`connector-hub: target kind "${kind.id}" is already registered`)
      }
      const sessionProblem = sessionClassProblem(kind.sessionClasses)
      if (sessionProblem !== undefined) {
        throw new Error(`connector-hub: target kind "${kind.id}": ${sessionProblem}`)
      }
      const record: KindRecord = {
        kind,
        unsubscribe: undefined,
        targets: [...kind.list()],
      }
      records.set(kind.id, record)
      let disposed = false
      const handle: TargetKindHandle = {
        changed: (): void => {
          if (records.get(kind.id) !== record) return
          sweep(record)
          deps.onChange()
        },
        removed: (target: TargetRef): Promise<void> => {
          if (records.get(kind.id) !== record) return Promise.resolve()
          record.targets = record.targets.filter((known) => !sameTarget(known, target))
          return cleanupTarget(target)
        },
        surface: (target: TargetRef): TargetSurfaceView => deps.operations.surface(kind, target),
        runApproved: (run: ApprovedRun): Promise<ToolOutcome> =>
          deps.operations.runApproved(kind, run),
        withdraw: (token: ApprovalToken): Promise<void> => {
          if (records.get(kind.id) !== record) return Promise.resolve()
          const pending = deps.pending.get(token.value)
          if (pending === undefined || pending.target.kind !== kind.id) return Promise.resolve()
          return deps.pending.delete(token.value)
        },
        dispose: (): void => {
          if (disposed) return
          disposed = true
          if (records.get(kind.id) !== record) return
          record.unsubscribe?.()
          records.delete(kind.id)
          deps.onChange()
        },
      }
      record.unsubscribe = kind.subscribe(() => {
        if (disposed || records.get(kind.id) !== record) return
        handle.changed()
      })
      deps.onChange()
      return handle
    },
    get(kindId) {
      return records.get(kindId)?.kind
    },
    list() {
      return [...records.values()].map((record) => record.kind)
    },
    targets() {
      return [...records.values()].flatMap((record) => [...record.kind.list()])
    },
    disposeAll() {
      for (const record of records.values()) record.unsubscribe?.()
      records.clear()
    },
  }
}
