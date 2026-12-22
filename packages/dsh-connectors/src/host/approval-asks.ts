import type { Disposer } from "../contract"
import type { AskView } from "../shared/hub-views"

export interface ApprovalAsks {
  open(ask: Omit<AskView, "id">): Disposer
  list(): readonly AskView[]
  subscribe(listener: () => void): Disposer
}

export function createApprovalAsks(deps: { readonly newId: () => string }): ApprovalAsks {
  const asks = new Map<string, AskView>()
  const listeners = new Set<() => void>()
  const changed = () => {
    for (const listener of [...listeners]) listener()
  }
  return {
    open(ask) {
      const id = deps.newId()
      asks.set(id, { id, ...ask })
      changed()
      let open = true
      return () => {
        if (!open) return
        open = false
        asks.delete(id)
        changed()
      }
    },
    list() {
      return [...asks.values()]
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
