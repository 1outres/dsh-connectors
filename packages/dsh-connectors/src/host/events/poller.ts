import type {
  ConnectorAccountRule,
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorPoll,
  ConnectorSettingValues,
  EventRecord,
  EventStreamHealth,
  EventStreamRef,
} from "../../contract"
import {
  EVENT_MAX_RETRY_MS,
  EVENT_POLL_TIMEOUT_MS,
  EVENT_RETRY_MS,
  eventPollProblem,
} from "../../shared/events"
import { canonicalJson } from "../../shared/json"
import type { ConnectionGateway } from "../connection-gateway"
import { streamKeyOf } from "./domain"
import type { EventStore } from "./store"

export interface EventStreamSpec {
  readonly entryId: string
  readonly connectionId: string
  readonly connector: string
  readonly rule: ConnectorAccountRule
  readonly source: ConnectorEventSource<unknown>
  readonly settings: ConnectorSettingValues
}

export interface EventPollerDeps {
  readonly store: EventStore
  readonly gateway: ConnectionGateway
  readonly now: () => number
  readonly later: (ms: number, work: () => void) => () => void
  readonly warn: (message: string) => void
  readonly onChange: () => void
  readonly wanted: (
    stream: EventStreamRef,
    events: readonly ConnectorEvent[],
  ) => readonly ConnectorEvent[]
  readonly delivered: (stream: EventStreamRef, records: readonly EventRecord[]) => void
  readonly retryMs?: number
  readonly maxRetryMs?: number
}

export interface EventPoller {
  sync(wanted: ReadonlyMap<string, EventStreamSpec>): void
  health(entryId: string, connectionId: string): EventStreamHealth
  dispose(): void
}

interface Loop {
  readonly key: string
  readonly spec: EventStreamSpec
  readonly controller: AbortController
  cancelTimer: () => void
  health: EventStreamHealth
  failures: number
  lastError: string | undefined
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
const IDLE: EventStreamHealth = { state: "idle" }

function sameSpec(left: EventStreamSpec, right: EventStreamSpec): boolean {
  return (
    left.entryId === right.entryId &&
    left.connectionId === right.connectionId &&
    left.connector === right.connector &&
    left.rule === right.rule &&
    left.source === right.source &&
    canonicalJson(left.settings) === canonicalJson(right.settings)
  )
}

export function createEventPoller(deps: EventPollerDeps): EventPoller {
  const retryMs = deps.retryMs ?? EVENT_RETRY_MS
  const maxRetryMs = deps.maxRetryMs ?? EVENT_MAX_RETRY_MS
  const loops = new Map<string, Loop>()
  let closed = false

  const current = (loop: Loop): boolean =>
    !closed && loops.get(loop.key) === loop && !loop.controller.signal.aborted

  const setHealth = (loop: Loop, next: EventStreamHealth): void => {
    if (JSON.stringify(loop.health) === JSON.stringify(next)) return
    loop.health = next
    deps.onChange()
  }

  const schedule = (loop: Loop, ms: number): void => {
    loop.cancelTimer()
    loop.cancelTimer = () => {}
    if (!current(loop)) return
    loop.cancelTimer = deps.later(ms, () => {
      loop.cancelTimer = () => {}
      if (!current(loop)) return
      run(loop)
    })
  }

  const run = (loop: Loop): void => {
    if (!current(loop)) return
    setHealth(loop, { state: "polling", since: deps.now() })
    void execute(loop).catch((error: unknown) => {
      deps.warn(
        `connector-hub: the event poll of entry "${loop.spec.entryId}" failed unexpectedly: ${messageOf(error)}`,
      )
    })
  }

  const execute = async (loop: Loop): Promise<void> => {
    const ref: EventStreamRef = {
      entryId: loop.spec.entryId,
      connectionId: loop.spec.connectionId,
    }
    try {
      const cursor = deps.store.stream(ref.entryId, ref.connectionId)?.cursor
      const timeout = new AbortController()
      const cancelTimeout = deps.later(EVENT_POLL_TIMEOUT_MS, () => {
        timeout.abort(new Error("the poll timed out"))
      })
      let polled: ConnectorPoll
      try {
        const signal = AbortSignal.any([loop.controller.signal, timeout.signal])
        const opened = await deps.gateway.open(ref.connectionId, loop.spec.rule, signal)
        if (!opened.ok) throw new Error(opened.reason.en)
        try {
          const raw: unknown = await loop.spec.source.poll(
            { connection: opened.connection, signal, settings: loop.spec.settings },
            cursor,
          )
          const problem = eventPollProblem(raw)
          if (problem !== undefined) throw new Error(problem)
          polled = raw as ConnectorPoll
        } finally {
          await opened.release()
        }
      } finally {
        cancelTimeout()
      }
      if (!current(loop)) return
      const records = await deps.store.receive({
        stream: ref,
        connector: loop.spec.connector,
        cursor: polled.cursor,
        events: deps.wanted(ref, polled.events),
        ...(polled.gap === undefined ? {} : { gap: polled.gap }),
      })
      if (!current(loop)) return
      loop.failures = 0
      loop.lastError = undefined
      setHealth(loop, { state: "ok", at: deps.now() })
      if (records.length > 0) deps.delivered(ref, records)
      schedule(loop, loop.spec.source.intervalMs)
    } catch (error) {
      if (!current(loop)) return
      const message = messageOf(error)
      loop.failures += 1
      const delay = Math.min(retryMs * 2 ** (loop.failures - 1), maxRetryMs)
      const at = deps.now()
      if (loop.lastError !== message) {
        deps.warn(
          `connector-hub: could not poll the events of entry "${loop.spec.entryId}" with connection "${loop.spec.connectionId}": ${message}`,
        )
      }
      loop.lastError = message
      setHealth(loop, { state: "failed", reason: message, at, retryAt: at + delay })
      schedule(loop, delay)
    }
  }

  const stopLoop = (key: string, loop: Loop): void => {
    loop.cancelTimer()
    loop.cancelTimer = () => {}
    if (loops.get(key) === loop) loops.delete(key)
    loop.controller.abort()
    deps.onChange()
  }

  return {
    sync(wanted) {
      if (closed) return
      for (const [key, loop] of [...loops]) {
        const next = wanted.get(key)
        if (next !== undefined && sameSpec(loop.spec, next)) continue
        stopLoop(key, loop)
      }
      for (const [key, spec] of wanted) {
        if (loops.has(key)) continue
        const loop: Loop = {
          key,
          spec,
          controller: new AbortController(),
          cancelTimer: () => {},
          health: IDLE,
          failures: 0,
          lastError: undefined,
        }
        loops.set(key, loop)
        deps.onChange()
        run(loop)
      }
    },
    health(entryId, connectionId) {
      return loops.get(streamKeyOf(entryId, connectionId))?.health ?? IDLE
    },
    dispose() {
      if (closed) return
      closed = true
      for (const loop of loops.values()) {
        loop.cancelTimer()
        loop.cancelTimer = () => {}
        loop.controller.abort()
      }
      loops.clear()
    },
  }
}
