import {
  CONNECTOR_ID,
  type Disposer,
  type TargetKind,
  type TargetKindHandle,
  type TargetRef,
  type TargetView,
} from "../contract"
import { sameTarget } from "../shared/entries"
import type { WriteQueue } from "./queue"
import type { ConnectorRepository } from "./repository"

export interface TargetKindRegistry {
  register(kind: TargetKind): TargetKindHandle
  get(kindId: string): TargetKind | undefined
  targets(): readonly TargetView[]
  disposeAll(): void
}

export interface TargetKindRegistryDeps {
  readonly repository: ConnectorRepository
  readonly queue: WriteQueue
  readonly onChange: () => void
}

interface KindRecord {
  readonly kind: TargetKind
  unsubscribe: Disposer | undefined
}

export function createTargetKindRegistry(deps: TargetKindRegistryDeps): TargetKindRegistry {
  const records = new Map<string, KindRecord>()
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
      const record: KindRecord = { kind, unsubscribe: undefined }
      records.set(kind.id, record)
      let disposed = false
      const handle: TargetKindHandle = {
        changed: (): void => {
          if (records.get(kind.id) !== record) return
          deps.onChange()
        },
        removed: (target: TargetRef): Promise<void> =>
          deps.queue.run(async () => {
            const entries = deps.repository
              .entries()
              .filter(
                (entry) => entry.scope.kind === "target" && sameTarget(entry.scope.target, target),
              )
            for (const entry of entries) {
              await deps.repository.deleteEntry(entry.id)
              await deps.repository.deleteState(entry.id)
              await deps.repository.deleteOverridesOfEntry(entry.id)
            }
            await deps.repository.deleteOverridesOfTarget(target)
            deps.onChange()
          }),
        dispose: (): void => {
          if (disposed) return
          disposed = true
          if (records.get(kind.id) !== record) return
          record.unsubscribe?.()
          records.delete(kind.id)
          deps.onChange()
        },
      }
      record.unsubscribe = kind.subscribe(() => handle.changed())
      return handle
    },
    get(kindId) {
      return records.get(kindId)?.kind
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
