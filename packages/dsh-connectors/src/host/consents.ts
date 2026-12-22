import type { ConnectorConsents, Disposer, ProcessConsentRequest } from "../contract"
import type { ConnectorRepository } from "./repository"

export interface ConsentStore extends ConnectorConsents {
  request(request: ProcessConsentRequest): void
  version(entryId: string): number
  pendingFor(entryId: string): readonly ProcessConsentRequest[]
}

export interface ConsentStoreDeps {
  readonly repository: ConnectorRepository
  readonly now: () => number
  readonly onChange: () => void
}

const keyOf = (entryId: string, digest: string) => JSON.stringify([entryId, digest])

export function createConsentStore(deps: ConsentStoreDeps): ConsentStore {
  const pending = new Map<string, ProcessConsentRequest>()
  const versions = new Map<string, number>()
  const listeners = new Set<() => void>()
  const bump = (entryId: string) => versions.set(entryId, (versions.get(entryId) ?? 0) + 1)
  const changed = () => {
    for (const listener of [...listeners]) listener()
    deps.onChange()
  }
  return {
    pending() {
      return [...pending.values()]
    },
    pendingFor(entryId) {
      return [...pending.values()].filter((request) => request.entryId === entryId)
    },
    granted(entryId, digest) {
      return deps.repository.consent(entryId, digest) !== undefined
    },
    async grant(entryId, digest) {
      if (entryId === "" || digest === "") {
        throw new Error("connector-hub: a consent needs an entry id and a digest")
      }
      const already = deps.repository.consent(entryId, digest) !== undefined
      if (!already) {
        await deps.repository.putConsent({
          entryId,
          digest,
          grantedAt: deps.now(),
        })
      }
      const key = keyOf(entryId, digest)
      const hadPending = pending.delete(key)
      if (!already || hadPending) {
        bump(entryId)
        changed()
      }
    },
    async revoke(entryId) {
      for (const key of [...pending.keys()]) {
        if (pending.get(key)?.entryId === entryId) {
          pending.delete(key)
        }
      }
      await deps.repository.deleteConsentsOfEntry(entryId)
      bump(entryId)
      changed()
    },
    subscribe(listener) {
      listeners.add(listener)
      const off: Disposer = () => {
        listeners.delete(listener)
      }
      return off
    },
    request(request) {
      if (deps.repository.consent(request.entryId, request.digest) !== undefined) return
      const key = keyOf(request.entryId, request.digest)
      if (pending.has(key)) return
      pending.set(key, request)
      bump(request.entryId)
      changed()
    },
    version(entryId) {
      return versions.get(entryId) ?? 0
    },
  }
}

export function needsConsent(
  consents: ConsentStore,
  entryId: string,
): readonly ProcessConsentRequest[] {
  return consents
    .pendingFor(entryId)
    .filter((request) => !consents.granted(entryId, request.digest))
}
