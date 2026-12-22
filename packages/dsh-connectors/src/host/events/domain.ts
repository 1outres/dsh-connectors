import { z } from "zod"
import type { ConnectorJson, EventRecord } from "../../contract"

const time = z.number().int().nonnegative()

export interface EventStreamRecord {
  readonly entryId: string
  readonly connectionId: string
  readonly connector: string
  readonly cursor: ConnectorJson
  readonly gap?: string
  readonly lastSeq: number
  readonly droppedThrough?: number
  readonly updatedAt: number
}

export const eventStreamRecordSchema: z.ZodType<EventStreamRecord> = z.strictObject({
  entryId: z.string().min(1),
  connectionId: z.string().min(1),
  connector: z.string().min(1),
  cursor: z.json(),
  gap: z.string().optional(),
  lastSeq: z.number().int().nonnegative(),
  droppedThrough: z.number().int().nonnegative().optional(),
  updatedAt: time,
})

const connectorEventSchema = z.strictObject({
  key: z.string().min(1),
  kind: z.string().min(1),
  occurredAt: time,
  summary: z.string(),
  ref: z.json(),
  own: z.boolean().optional(),
})

export const eventRecordSchema: z.ZodType<EventRecord> = z.strictObject({
  seq: z.number().int().positive(),
  stream: z.strictObject({
    entryId: z.string().min(1),
    connectionId: z.string().min(1),
  }),
  connector: z.string().min(1),
  event: connectorEventSchema,
  receivedAt: time,
})

export function streamKeyOf(entryId: string, connectionId: string): string {
  return JSON.stringify([entryId, connectionId])
}

export function recordKeyOf(entryId: string, connectionId: string, seq: number): string {
  return JSON.stringify([entryId, connectionId, seq])
}
