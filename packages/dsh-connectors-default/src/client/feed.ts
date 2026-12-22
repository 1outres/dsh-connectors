import { followStream } from "@loutres/dsh-connectors/client"
import type {
  SenderMatch,
  SenderPolicyView,
  SenderRuleChange,
  SendersSnapshot,
  SenderUnknown,
} from "../mail/shared/senders"
import type { Observable, RemoteResult } from "./dsh"
import type { SendersRemote } from "./remote"

export type Loaded<T> =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly value: T }
  | { readonly status: "failed"; readonly message: string }

export interface SendersClient {
  readonly snapshot: Observable<Loaded<SendersSnapshot>>
  setUnknown(connectionId: string, unknown: SenderUnknown): Promise<SenderPolicyView>
  putRules(connectionId: string, rules: readonly SenderRuleChange[]): Promise<SenderPolicyView>
  removeRule(connectionId: string, match: SenderMatch): Promise<SenderPolicyView>
}

export interface SendersClientDeps {
  readonly remote: Promise<SendersRemote>
  readonly generation: Observable<object | undefined>
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

async function settled<T>(pending: Promise<RemoteResult<T>>): Promise<T> {
  const result = await pending
  if (result.ok) return result.value
  throw new Error(result.error.message ?? "the request was refused")
}

function snapshotFeed(deps: SendersClientDeps): Observable<Loaded<SendersSnapshot>> {
  let current: Loaded<SendersSnapshot> = { status: "loading" }
  const listeners = new Set<() => void>()
  let stop: (() => void) | undefined
  const set = (next: Loaded<SendersSnapshot>) => {
    current = next
    for (const listener of [...listeners]) listener()
  }
  const start = () => {
    let stopped = false
    let unfollow: (() => void) | undefined
    void deps.remote.then(
      (remote) => {
        if (stopped) return
        unfollow = followStream<SendersSnapshot>({
          generation: deps.generation,
          open: () => remote.watch(),
          item: (value) => set({ status: "ready", value }),
          lost: (message) => {
            if (message !== undefined) set({ status: "failed", message })
          },
        })
      },
      (error: unknown) => set({ status: "failed", message: messageOf(error) }),
    )
    return () => {
      stopped = true
      unfollow?.()
    }
  }
  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      if (listeners.size === 1) stop = start()
      return () => {
        if (!listeners.delete(listener)) return
        if (listeners.size === 0) {
          stop?.()
          stop = undefined
        }
      }
    },
  }
}

export function createSendersClient(deps: SendersClientDeps): SendersClient {
  return {
    snapshot: snapshotFeed(deps),
    setUnknown: async (connectionId, unknown) =>
      settled((await deps.remote).setUnknown(connectionId, unknown)),
    putRules: async (connectionId, rules) =>
      settled((await deps.remote).putRules(connectionId, rules)),
    removeRule: async (connectionId, match) =>
      settled((await deps.remote).removeRule(connectionId, match)),
  }
}
