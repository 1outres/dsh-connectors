import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import type { ConnectorSender } from "../../shared/senders"
import { SENDER_MATCH_KINDS, SENDER_UNKNOWNS, SENDER_VERDICTS } from "../../shared/senders"

const time = z.number().int().nonnegative()

const originSchema = z.strictObject({
  surface: z.string().min(1),
  who: z.string().min(1).optional(),
  place: z.string().min(1).optional(),
})

const matchSchema = z.strictObject({
  kind: z.enum(SENDER_MATCH_KINDS),
  value: z.string().min(1),
})

const ruleSchema = z.strictObject({
  match: matchSchema,
  verdict: z.enum(SENDER_VERDICTS),
  decidedAt: time,
  origin: originSchema,
})

export const senderPolicyRecordSchema = z.object({
  connectionId: z.string().min(1),
  unknown: z.enum(SENDER_UNKNOWNS),
  rules: z.array(ruleSchema),
  updatedAt: time,
})

export type SenderPolicyRecord = z.infer<typeof senderPolicyRecordSchema>

export const connectorSenderSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("self") }),
  z.strictObject({ kind: z.literal("external"), address: z.string(), verified: z.boolean() }),
  z.strictObject({ kind: z.literal("anonymous") }),
])

const heldEventSchema = z.object({
  key: z.string().min(1),
  kind: z.string().min(1),
  occurredAt: time,
  summary: z.string(),
  ref: z.json(),
  sender: connectorSenderSchema,
})

export type HeldEvent = Omit<z.infer<typeof heldEventSchema>, "ref"> & {
  readonly ref: ConnectorJson
  readonly sender: ConnectorSender
}

export const holdRecordSchema = z.object({
  key: z.string().min(1),
  connectionId: z.string().min(1),
  connectorId: z.string().min(1),
  address: z.string().min(1),
  held: z.array(heldEventSchema),
  arrived: z.number().int().positive(),
  createdAt: time,
  updatedAt: time,
})

export interface HoldRecord {
  readonly key: string
  readonly connectionId: string
  readonly connectorId: string
  readonly address: string
  readonly held: readonly HeldEvent[]
  readonly arrived: number
  readonly createdAt: number
  readonly updatedAt: number
}

export const outboxRecordSchema = z.object({
  stream: z.string().min(1),
  events: z.array(heldEventSchema),
  gap: z.string().min(1).optional(),
})

export interface OutboxRecord {
  readonly stream: string
  readonly events: readonly HeldEvent[]
  readonly gap?: string
}

export const SENDERS_DOMAIN = {
  name: "dsh_connectors_default_senders",
  version: 1,
  compatibleVersions: [],
  invalidRecords: "backup-and-skip",
  tables: {
    policies: { valueSchema: senderPolicyRecordSchema },
    holds: { valueSchema: holdRecordSchema },
    outbox: { valueSchema: outboxRecordSchema },
  },
} as const
