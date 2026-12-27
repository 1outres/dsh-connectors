export interface OwnThread {
  readonly repository: string
  readonly kind: "thread" | "commit" | "release"
  readonly id: string
}

export interface OwnChanges {
  record(connectionId: string, thread: OwnThread, updatedAt: string): void
  isOwn(connectionId: string, thread: OwnThread, updatedAt: string): boolean
}

export const OWN_KEEP_MS = 30 * 60_000
const OWN_LIMIT = 1000

function keyOf(connectionId: string, thread: OwnThread, updatedAt: string): string {
  return JSON.stringify([connectionId, thread.repository, thread.kind, thread.id, updatedAt])
}

export function createOwnChanges(now: () => number, keepMs = OWN_KEEP_MS): OwnChanges {
  const seen = new Map<string, number>()
  const sweep = () => {
    const limit = now() - keepMs
    for (const [key, at] of seen) if (at < limit) seen.delete(key)
    while (seen.size > OWN_LIMIT) {
      const first = seen.keys().next()
      if (first.done === true) break
      seen.delete(first.value)
    }
  }
  return {
    record(connectionId, thread, updatedAt) {
      sweep()
      seen.set(keyOf(connectionId, thread, updatedAt), now())
    },
    isOwn(connectionId, thread, updatedAt) {
      sweep()
      return seen.has(keyOf(connectionId, thread, updatedAt))
    },
  }
}
