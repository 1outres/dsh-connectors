import type {
  ConnectorAttachment,
  ConnectorAttachmentSource,
  ConnectorContext,
  TargetRef,
} from "../contract"
import { sameTarget } from "../shared/entries"

export interface AttachmentKey {
  readonly target: TargetRef
  readonly entryId: string
  readonly connectorId: string
}

export interface ConnectorAttachments {
  get(
    key: AttachmentKey,
    source: ConnectorAttachmentSource<unknown>,
    context: (signal: AbortSignal) => ConnectorContext,
  ): Promise<unknown>
  release(key: AttachmentKey): Promise<void>
  releaseTarget(target: TargetRef): Promise<void>
  releaseEntry(entryId: string): Promise<void>
  releaseTargetEntry(target: TargetRef, entryId: string): Promise<void>
  dispose(): Promise<void>
}

interface Held {
  readonly key: AttachmentKey
  readonly lifetime: AbortController
  readonly opened: Promise<ConnectorAttachment<unknown>>
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function createConnectorAttachments(deps: {
  warn(message: string): void
}): ConnectorAttachments {
  const held = new Map<string, Held>()
  const keyOf = (key: AttachmentKey) =>
    JSON.stringify([key.target.kind, key.target.id, key.entryId])

  const close = async (key: string, entry: Held): Promise<void> => {
    if (held.get(key) === entry) held.delete(key)
    entry.lifetime.abort()
    const resource = await entry.opened.catch(() => undefined)
    if (resource === undefined) return
    try {
      await resource.dispose()
    } catch (error) {
      deps.warn(
        `connector-hub: could not dispose the resource of connector "${entry.key.connectorId}": ${messageOf(error)}`,
      )
    }
  }

  return {
    async get(key, source, context) {
      const id = keyOf(key)
      let entry = held.get(id)
      if (entry === undefined) {
        const lifetime = new AbortController()
        const opened = Promise.resolve().then(() => source.open(context(lifetime.signal)))
        const created: Held = { key, lifetime, opened }
        entry = created
        held.set(id, created)
        void opened.then(
          (resource) => {
            void resource.ended?.then(
              () => {
                if (held.get(id) === created) {
                  created.lifetime.abort()
                  held.delete(id)
                }
              },
              () => {
                if (held.get(id) === created) {
                  created.lifetime.abort()
                  held.delete(id)
                }
              },
            )
          },
          () => {
            if (held.get(id) === created) {
              created.lifetime.abort()
              held.delete(id)
            }
          },
        )
      }
      return (await entry.opened).value
    },
    release(key) {
      const id = keyOf(key)
      const entry = held.get(id)
      if (entry === undefined) return Promise.resolve()
      return close(id, entry)
    },
    async releaseTarget(target) {
      const closing: Promise<void>[] = []
      for (const [id, entry] of [...held]) {
        if (sameTarget(entry.key.target, target)) closing.push(close(id, entry))
      }
      await Promise.all(closing)
    },
    async releaseEntry(entryId) {
      const closing: Promise<void>[] = []
      for (const [id, entry] of [...held]) {
        if (entry.key.entryId === entryId) closing.push(close(id, entry))
      }
      await Promise.all(closing)
    },
    async releaseTargetEntry(target, entryId) {
      const closing: Promise<void>[] = []
      for (const [id, entry] of [...held]) {
        if (sameTarget(entry.key.target, target) && entry.key.entryId === entryId) {
          closing.push(close(id, entry))
        }
      }
      await Promise.all(closing)
    },
    async dispose() {
      await Promise.all([...held].map(([id, entry]) => close(id, entry)))
    },
  }
}
