import type { ConnectorEvent } from "./definition"
import type { Disposer } from "./json"
import type { TargetRef } from "./targets"

export interface EventStreamRef {
  readonly entryId: string
  readonly connectionId: string
}

export interface EventRecord {
  readonly seq: number
  readonly stream: EventStreamRef
  readonly connector: string
  readonly event: ConnectorEvent
  readonly receivedAt: number
}

export type EventStreamHealth =
  | { readonly state: "idle" }
  | { readonly state: "polling"; readonly since: number }
  | { readonly state: "ok"; readonly at: number }
  | {
      readonly state: "failed"
      readonly reason: string
      readonly at: number
      readonly retryAt: number
    }

export interface EventStreamView {
  readonly stream: EventStreamRef
  readonly connector: string
  readonly health: EventStreamHealth
  readonly gap?: string
}

export interface EventInterest {
  readonly target: TargetRef
  readonly entryId: string
}

export interface EventBatch {
  readonly target: TargetRef
  readonly stream: EventStreamRef
  readonly records: readonly EventRecord[]
}

export interface EventSubscription {
  readonly targetKind: string
  interests(): readonly EventInterest[]
  deliver(batch: EventBatch): void
}

export interface EventRead {
  readonly records: readonly EventRecord[]
  readonly next: number
  readonly gap: boolean
}

export interface ConnectorEventFeed {
  subscribe(subscription: EventSubscription): Disposer
  interestsChanged(targetKind: string): void
  read(target: TargetRef, stream: EventStreamRef, afterSeq: number, limit: number): EventRead
  streams(target: TargetRef): readonly EventStreamView[]
  subscribeHealth(listener: () => void): Disposer
}
