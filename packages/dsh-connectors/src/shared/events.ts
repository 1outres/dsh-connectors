import type { ConnectorEvent, EventRead, EventRecord } from "../contract"
import { isConnectorJson } from "./json"

export const EVENT_RETENTION_COUNT = 500
export const EVENT_RETENTION_MS = 7 * 24 * 60 * 60_000
export const EVENT_POLL_TIMEOUT_MS = 120_000
export const EVENT_PRUNE_INTERVAL_MS = 60 * 60_000
export const EVENT_RETRY_MS = 5_000
export const EVENT_MAX_RETRY_MS = 300_000

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
}

function eventProblem(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return "an event that is not one"
  const event = value as { readonly [key: string]: unknown }
  if (typeof event.key !== "string" || event.key === "") {
    return "an event that is not one"
  }
  if (typeof event.kind !== "string" || event.kind === "") {
    return "an event that is not one"
  }
  if (!isTime(event.occurredAt)) return "an event that is not one"
  if (typeof event.summary !== "string") return "an event that is not one"
  if (!isConnectorJson(event.ref)) return "an event that is not one"
  if (event.own !== undefined && typeof event.own !== "boolean") {
    return "an event that is not one"
  }
  return undefined
}

export function eventPollProblem(result: unknown): string | undefined {
  if (typeof result !== "object" || result === null) return "the poll returned no result"
  const poll = result as { readonly [key: string]: unknown }
  if (!Array.isArray(poll.events)) return "the poll's events are not a list"
  if (!isConnectorJson(poll.cursor)) return "the poll's cursor is not JSON"
  if (poll.gap !== undefined && typeof poll.gap !== "string") {
    return "the poll's gap is not text"
  }
  for (const event of poll.events) {
    if (eventProblem(event) !== undefined) return "the poll returned an event that is not one"
  }
  return undefined
}

export type EventScope = (event: ConnectorEvent) => boolean

export interface EventTrim {
  readonly kept: readonly EventRecord[]
  readonly dropped: readonly EventRecord[]
}

export function trimEventRecords(records: readonly EventRecord[], now: number): EventTrim {
  const ordered = [...records].sort((left, right) => left.seq - right.seq)
  const fresh = ordered.filter((record) => now - record.receivedAt <= EVENT_RETENTION_MS)
  const kept = fresh.slice(Math.max(0, fresh.length - EVENT_RETENTION_COUNT))
  const keptSeqs = new Set(kept.map((record) => record.seq))
  const dropped = ordered.filter((record) => !keptSeqs.has(record.seq))
  return { kept, dropped }
}

export function readEventRecords(
  records: readonly EventRecord[],
  afterSeq: number,
  limit: number,
  droppedThrough: number | undefined,
  inScope: EventScope,
): EventRead {
  const ordered = [...records]
    .sort((left, right) => left.seq - right.seq)
    .filter((record) => record.seq > afterSeq)
  const matching = ordered.filter((record) => inScope(record.event))
  const kept = matching.slice(0, limit)
  const gap = droppedThrough !== undefined && droppedThrough > afterSeq
  const lastRead = matching.length > limit ? kept.at(-1) : ordered.at(-1)
  const next = lastRead?.seq ?? Math.max(afterSeq, droppedThrough ?? 0)
  return { records: kept, next, gap }
}
