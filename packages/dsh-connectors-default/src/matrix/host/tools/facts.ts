import type {
  ConnectorJson,
  ConnectorPreviewField,
  ConnectorRun,
} from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import { accessOf, type MatrixAccess, type MatrixRun } from "../access"
import { MatrixError } from "../matrix/failure"
import type { MatrixEvent } from "../model/event"
import { isRedactedEvent, relationOf } from "../model/events"
import { isRecord, limitText, recordField, stringArrayField, stringField } from "../model/fields"
import { showTime } from "../model/text"
import { requireRoomInScope } from "./scope"

export const TARGET_TEXT_CHARS = 4000

export const roomFactSchema = z.object({
  room_id: z.string(),
  name: z.string().nullable(),
})

export const targetFactSchema = z.object({
  event_id: z.string(),
  type: z.string(),
  sender: z.string(),
  msgtype: z.string().nullable(),
  body: z.string(),
  redacted: z.boolean(),
  edited_at: z.number().nullable(),
  mentions: z.array(z.string()),
  rel_type: z.string().nullable(),
})

export const targetOnlySnapshotSchema = z.object({
  room: roomFactSchema,
  target: targetFactSchema,
})

export const sendSnapshotSchema = z.object({
  room: roomFactSchema,
  reply_to: targetFactSchema.nullable(),
  thread_root: targetFactSchema.nullable(),
})

export type RoomFact = z.infer<typeof roomFactSchema>
export type TargetFact = z.infer<typeof targetFactSchema>
export type TargetOnlySnapshot = z.infer<typeof targetOnlySnapshotSchema>
export type SendSnapshot = z.infer<typeof sendSnapshotSchema>

export function snapshotOf<T>(schema: z.ZodType<T>, snapshot: ConnectorJson | undefined): T {
  const result = schema.safeParse(snapshot)
  if (!result.success) {
    throw new Error("the approval data is missing or not valid; ask again")
  }
  return result.data
}

export function endToEndReadError(roomId: string): Error {
  return new Error(
    `The Matrix room ${roomId} is end-to-end encrypted. This connector cannot read its messages.`,
  )
}

export function endToEndWriteError(roomId: string): Error {
  return new Error(
    `The Matrix room ${roomId} is end-to-end encrypted. This connector cannot send messages there.`,
  )
}

async function membershipOf(
  access: MatrixAccess,
  roomId: string,
  signal: AbortSignal,
): Promise<string | undefined> {
  const content = await access.client.roomState(roomId, "m.room.member", access.me, signal)
  return content === undefined ? undefined : stringField(content, "membership")
}

export async function roomEncrypted(
  access: MatrixAccess,
  roomId: string,
  signal: AbortSignal,
): Promise<boolean> {
  return (await access.client.roomState(roomId, "m.room.encryption", "", signal)) !== undefined
}

export async function requireReadable(run: MatrixRun, roomId: string): Promise<void> {
  await requireRoomInScope(run, roomId)
  if (await roomEncrypted(accessOf(run), roomId, run.signal)) throw endToEndReadError(roomId)
}

export async function requireJoined(
  access: MatrixAccess,
  roomId: string,
  signal: AbortSignal,
): Promise<void> {
  let membership: string | undefined
  try {
    membership = await membershipOf(access, roomId, signal)
  } catch (error) {
    if (
      error instanceof MatrixError &&
      (error.failure.kind === "forbidden" || error.failure.kind === "not-found")
    ) {
      throw new Error(`You are not in the Matrix room ${roomId}. Join it first.`)
    }
    throw error
  }
  if (membership !== "join") {
    throw new Error(`You are not in the Matrix room ${roomId}. Join it first.`)
  }
}

export async function roomNameOf(
  access: MatrixAccess,
  roomId: string,
  signal: AbortSignal,
): Promise<string | null> {
  const content = await access.client.roomState(roomId, "m.room.name", "", signal)
  const name = content === undefined ? undefined : stringField(content, "name")
  return name === undefined || name === "" ? null : name
}

export async function roomFactOf(
  run: MatrixRun,
  roomId: string,
  options: { readonly allowEncrypted?: boolean } = {},
): Promise<RoomFact> {
  await requireRoomInScope(run, roomId)
  const access = accessOf(run)
  await requireJoined(access, roomId, run.signal)
  if (options.allowEncrypted !== true && (await roomEncrypted(access, roomId, run.signal))) {
    throw endToEndWriteError(roomId)
  }
  return { room_id: roomId, name: await roomNameOf(access, roomId, run.signal) }
}

export async function recheckRoom(
  run: MatrixRun,
  roomId: string,
  options: { readonly allowEncrypted?: boolean } = {},
): Promise<void> {
  await roomFactOf(run, roomId, options)
}

function mentionIdsOf(value: unknown): readonly string[] {
  return isRecord(value) ? (stringArrayField(value, "user_ids") ?? []) : []
}

function finalMentions(event: MatrixEvent, latestEdit: MatrixEvent | undefined): readonly string[] {
  const content =
    latestEdit === undefined
      ? event.content
      : (recordField(latestEdit.content, "m.new_content") ?? latestEdit.content)
  return mentionIdsOf(content["m.mentions"])
}

function originalTextOf(event: MatrixEvent): string {
  if (isRedactedEvent(event)) return ""
  if (event.type === "m.room.message") return stringField(event.content, "body") ?? ""
  if (event.type === "m.reaction") {
    const relates = recordField(event.content, "m.relates_to")
    const key = relates === undefined ? undefined : stringField(relates, "key")
    return key === undefined || key === "" ? "reaction" : `reaction ${key}`
  }
  return `[${event.type}]`
}

function targetFactOf(event: MatrixEvent, latestEdit: MatrixEvent | undefined): TargetFact {
  return {
    event_id: event.event_id ?? "",
    type: event.type,
    sender: event.sender,
    msgtype:
      event.type === "m.room.message" ? (stringField(event.content, "msgtype") ?? null) : null,
    body: limitText(originalTextOf(event), TARGET_TEXT_CHARS),
    redacted: isRedactedEvent(event),
    edited_at: latestEdit === undefined ? null : (latestEdit.origin_server_ts ?? 0),
    mentions: [...finalMentions(event, latestEdit)],
    rel_type: relationOf(event).relType ?? null,
  }
}

export async function targetFactOfEvent(
  access: MatrixAccess,
  roomId: string,
  eventId: string,
  signal: AbortSignal,
): Promise<TargetFact> {
  const event = await access.client.event(roomId, eventId, signal)
  const edits = await access.client.relations(roomId, eventId, "m.replace", { limit: 1 }, signal)
  return targetFactOf(event, edits.chunk[0])
}

export async function recheckTarget(
  access: MatrixAccess,
  roomId: string,
  shown: TargetFact,
  signal: AbortSignal,
): Promise<void> {
  const now = await targetFactOfEvent(access, roomId, shown.event_id, signal)
  if (
    now.sender !== shown.sender ||
    now.type !== shown.type ||
    now.msgtype !== shown.msgtype ||
    now.body !== shown.body ||
    now.redacted !== shown.redacted ||
    now.edited_at !== shown.edited_at ||
    now.rel_type !== shown.rel_type
  ) {
    throw new Error("the message changed since it was shown for approval; read it again")
  }
}

export function approvedSnapshotOf<Access, Attachment, T>(
  schema: z.ZodType<T>,
  run: ConnectorRun<Access, Attachment>,
): T {
  return snapshotOf(schema, run.trigger.kind === "approval" ? run.trigger.snapshot : undefined)
}

export function roomPreviewField(room: RoomFact): ConnectorPreviewField {
  return {
    label: "Room",
    value: room.name === null ? room.room_id : `${room.name} (${room.room_id})`,
  }
}

export function targetPreviewText(fact: TargetFact): string {
  if (fact.redacted) return `${fact.sender}: [redacted]`
  const body = fact.body === "" ? `[${fact.type}]` : fact.body
  return `${fact.sender}: ${oneLine(body)}`
}

export function targetPreviewFields(label: string, fact: TargetFact): ConnectorPreviewField[] {
  return [
    { label, value: targetPreviewText(fact) },
    ...(fact.edited_at === null
      ? []
      : [{ label: `${label} edited`, value: showTime(fact.edited_at) }]),
  ]
}

export function requireNotRedacted(fact: TargetFact, what: string): void {
  if (fact.redacted) throw new Error(`${what} is already redacted`)
}

export function requireThreadRoot(fact: TargetFact): void {
  requireNotRedacted(fact, "the thread root")
  if (fact.type !== "m.room.message" || fact.rel_type !== null) {
    throw new Error("a thread root must be a message without a relation")
  }
}
