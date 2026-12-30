import type {
  ConnectorEvent,
  ConnectorJson,
  EventRead,
  EventRecord,
  EventStreamRef,
} from "../../contract"
import { type EventScope, readEventRecords, trimEventRecords } from "../../shared/events"
import type { WriteQueue } from "../queue"
import type { ConnectorTable } from "../repository"
import { type EventStreamRecord, recordKeyOf, streamKeyOf } from "./domain"

export interface EventStoreDeps {
  readonly streams: ConnectorTable<EventStreamRecord>
  readonly records: ConnectorTable<EventRecord>
  readonly queue: WriteQueue
  readonly now: () => number
}

export interface EventReceive {
  readonly stream: EventStreamRef
  readonly connector: string
  readonly cursor: ConnectorJson
  readonly events: readonly ConnectorEvent[]
  readonly gap?: string
}

export interface EventStore {
  stream(entryId: string, connectionId: string): EventStreamRecord | undefined
  streams(): readonly EventStreamRecord[]
  read(stream: EventStreamRef, afterSeq: number, limit: number, inScope: EventScope): EventRead
  receive(input: EventReceive): Promise<readonly EventRecord[]>
  drop(entryId: string, connectionId: string): Promise<void>
  prune(): Promise<readonly EventStreamRef[]>
}

function comparableEvent(event: ConnectorEvent): ConnectorEvent {
  return {
    key: event.key,
    kind: event.kind,
    occurredAt: event.occurredAt,
    summary: event.summary,
    ref: event.ref,
    ...(event.own === undefined ? {} : { own: event.own }),
  }
}

export function createEventStore(deps: EventStoreDeps): EventStore {
  const recordsOf = (entryId: string, connectionId: string): EventRecord[] =>
    [...deps.records.entries()]
      .map(([, record]) => record)
      .filter(
        (record) =>
          record.stream.entryId === entryId && record.stream.connectionId === connectionId,
      )
  const allRecords = (): EventRecord[] => [...deps.records.entries()].map(([, record]) => record)
  const maxSeq = (records: readonly EventRecord[]): number =>
    records.reduce((highest, record) => Math.max(highest, record.seq), 0)

  return {
    stream(entryId, connectionId) {
      return deps.streams.get(streamKeyOf(entryId, connectionId))
    },
    streams() {
      return [...deps.streams.entries()].map(([, record]) => record)
    },
    read(stream, afterSeq, limit, inScope) {
      const record = deps.streams.get(streamKeyOf(stream.entryId, stream.connectionId))
      return readEventRecords(
        recordsOf(stream.entryId, stream.connectionId),
        afterSeq,
        limit,
        record?.droppedThrough,
        inScope,
      )
    },
    receive(input) {
      return deps.queue.run(async () => {
        const now = deps.now()
        const { entryId, connectionId } = input.stream
        const key = streamKeyOf(entryId, connectionId)
        const existing = deps.streams.get(key)
        const existingRecords = recordsOf(entryId, connectionId)
        if (existing === undefined) {
          await deps.streams.put(key, {
            entryId,
            connectionId,
            connector: input.connector,
            cursor: input.cursor,
            ...(input.gap === undefined ? {} : { gap: input.gap }),
            lastSeq: maxSeq(existingRecords),
            updatedAt: now,
          })
          return []
        }
        const seen = new Set(existingRecords.map((record) => record.event.key))
        let seq = Math.max(existing.lastSeq, maxSeq(existingRecords))
        const fresh: EventRecord[] = []
        for (const event of input.events) {
          if (seen.has(event.key)) continue
          seen.add(event.key)
          seq += 1
          const record: EventRecord = {
            seq,
            stream: { entryId, connectionId },
            connector: input.connector,
            event: comparableEvent(event),
            receivedAt: now,
          }
          await deps.records.put(recordKeyOf(entryId, connectionId, seq), record)
          fresh.push(record)
        }
        const trimmed = trimEventRecords([...existingRecords, ...fresh], now)
        for (const record of trimmed.dropped) {
          await deps.records.delete(recordKeyOf(entryId, connectionId, record.seq))
        }
        const droppedThrough = Math.max(
          existing.droppedThrough ?? 0,
          ...trimmed.dropped.map((record) => record.seq),
        )
        const gap = input.gap ?? existing.gap
        await deps.streams.put(key, {
          entryId,
          connectionId,
          connector: input.connector,
          cursor: input.cursor,
          ...(gap === undefined ? {} : { gap }),
          lastSeq: seq,
          ...(droppedThrough === 0 ? {} : { droppedThrough }),
          updatedAt: now,
        })
        const keptSeqs = new Set(trimmed.kept.map((record) => record.seq))
        return fresh.filter((record) => keptSeqs.has(record.seq))
      })
    },
    drop(entryId, connectionId) {
      return deps.queue.run(async () => {
        for (const record of recordsOf(entryId, connectionId)) {
          await deps.records.delete(recordKeyOf(entryId, connectionId, record.seq))
        }
        await deps.streams.delete(streamKeyOf(entryId, connectionId))
      })
    },
    prune() {
      return deps.queue.run(async () => {
        const now = deps.now()
        const groups = new Map<
          string,
          { readonly stream: EventStreamRef; records: EventRecord[] }
        >()
        for (const record of allRecords()) {
          const key = streamKeyOf(record.stream.entryId, record.stream.connectionId)
          const group = groups.get(key)
          if (group === undefined) {
            groups.set(key, {
              stream: { entryId: record.stream.entryId, connectionId: record.stream.connectionId },
              records: [record],
            })
          } else {
            group.records.push(record)
          }
        }
        const changed: EventStreamRef[] = []
        for (const [key, group] of groups) {
          const trimmed = trimEventRecords(group.records, now)
          if (trimmed.dropped.length === 0) continue
          for (const record of trimmed.dropped) {
            await deps.records.delete(
              recordKeyOf(group.stream.entryId, group.stream.connectionId, record.seq),
            )
          }
          const existing = deps.streams.get(key)
          if (existing !== undefined) {
            const droppedThrough = Math.max(
              existing.droppedThrough ?? 0,
              ...trimmed.dropped.map((record) => record.seq),
            )
            await deps.streams.put(key, { ...existing, droppedThrough, updatedAt: now })
          }
          changed.push(group.stream)
        }
        return changed
      })
    },
  }
}
