import type { ManagedReadinessSource } from "@loutres/dsh-connectors/contract"
import type { ProtonReadiness } from "../../shared/readiness"

export interface ReadinessCell extends ManagedReadinessSource {
  set(readiness: ProtonReadiness): void
}

const same = (a: ProtonReadiness, b: ProtonReadiness) => JSON.stringify(a) === JSON.stringify(b)

export function createReadinessCell(initial: ProtonReadiness): ReadinessCell {
  let current = initial
  const listeners = new Set<() => void>()
  return {
    read: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    set(readiness) {
      if (same(current, readiness)) return
      current = readiness
      for (const listener of [...listeners]) listener()
    },
  }
}
