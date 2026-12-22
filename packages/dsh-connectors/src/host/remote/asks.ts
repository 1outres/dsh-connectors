import type { Disposer } from "../../contract"
import type { AsksSnapshot } from "../../shared/hub-views"
import type { ApprovalAsks } from "../approval-asks"
import { type RemoteCaller, requireOwner } from "./caller"

export interface AsksHandlers {
  snapshot(caller: RemoteCaller | undefined): () => AsksSnapshot
  subscribe(listener: () => void): Disposer
}

export function createAsksHandlers(asks: ApprovalAsks): AsksHandlers {
  return {
    snapshot(caller) {
      requireOwner(caller, "sees what connector calls ask for")
      return () => ({ asks: asks.list() })
    },
    subscribe: (listener) => asks.subscribe(listener),
  }
}
