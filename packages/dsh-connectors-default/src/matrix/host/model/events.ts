import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { json } from "../../../mail/library"
import type { MatrixEvent } from "./event"

export const MESSAGE_MENTION = "matrix.message.mention"
export const MESSAGE_DIRECT = "matrix.message.direct"
export const MESSAGE_THREAD_REPLY = "matrix.message.thread_reply"
export const MESSAGE_ROOM = "matrix.message.room"
export const ROOM_INVITE = "matrix.room.invite"

export interface MatrixCursor {
  readonly since: string
  readonly joined: readonly string[]
  readonly names: Readonly<Record<string, string>>
  readonly direct: readonly string[]
  readonly encrypted: readonly string[]
  readonly threads: Readonly<Record<string, boolean>>
}

export interface MessageKindOptions {
  readonly me: string
  readonly direct: boolean
  readonly threadRelevant: boolean
}

export interface Relation {
  readonly relType?: string
  readonly eventId?: string
  readonly inReplyTo?: string
  readonly key?: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export function relationOf(event: MatrixEvent): Relation {
  const relates = event.content["m.relates_to"]
  if (!isRecord(relates)) return {}
  const inReply = relates["m.in_reply_to"]
  return {
    ...(typeof relates.rel_type === "string" ? { relType: relates.rel_type } : {}),
    ...(typeof relates.event_id === "string" ? { eventId: relates.event_id } : {}),
    ...(isRecord(inReply) && typeof inReply.event_id === "string"
      ? { inReplyTo: inReply.event_id }
      : {}),
    ...(typeof relates.key === "string" ? { key: relates.key } : {}),
  }
}

export function threadRootOf(event: MatrixEvent): string | undefined {
  const relation = relationOf(event)
  return relation.relType === "m.thread" ? relation.eventId : undefined
}

export function isEditEvent(event: MatrixEvent): boolean {
  return relationOf(event).relType === "m.replace"
}

export function isRedactedEvent(event: MatrixEvent): boolean {
  const unsigned = event.unsigned
  if (isRecord(unsigned) && unsigned.redacted_because !== undefined) return true
  return event.type === "m.room.message" && Object.keys(event.content).length === 0
}

export function mentionsUser(event: MatrixEvent, userId: string): boolean {
  const mentions = event.content["m.mentions"]
  if (!isRecord(mentions)) return false
  const ids = mentions.user_ids
  if (Array.isArray(ids) && ids.some((id) => id === userId)) return true
  return mentions.room === true
}

export function messageBodyOf(event: MatrixEvent): string | undefined {
  const body = event.content.body
  return typeof body === "string" ? body : undefined
}

export function displayBodyOf(event: MatrixEvent): string | undefined {
  const edit = isEditEvent(event)
  if (edit) {
    const next = event.content["m.new_content"]
    if (isRecord(next) && typeof next.body === "string") return next.body
  }
  return messageBodyOf(event)
}

export function messageKindOf(event: MatrixEvent, options: MessageKindOptions): string | undefined {
  if (event.type !== "m.room.message") return undefined
  const relation = relationOf(event)
  if (relation.relType === "m.replace" || relation.relType === "m.annotation") return undefined
  if (mentionsUser(event, options.me)) return MESSAGE_MENTION
  if (options.direct) return MESSAGE_DIRECT
  if (relation.relType === "m.thread" && options.threadRelevant) return MESSAGE_THREAD_REPLY
  return isRedactedEvent(event) ? undefined : MESSAGE_ROOM
}

function stringsOf(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) return undefined
  return [...(value as readonly string[])]
}

function stringRecordOf(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value) || Object.values(value).some((item) => typeof item !== "string")) {
    return undefined
  }
  return { ...(value as Record<string, string>) }
}

function booleanRecordOf(value: unknown): Record<string, boolean> | undefined {
  if (!isRecord(value) || Object.values(value).some((item) => typeof item !== "boolean")) {
    return undefined
  }
  return { ...(value as Record<string, boolean>) }
}

export function cursorOf(value: ConnectorJson | undefined): MatrixCursor | undefined {
  if (value === undefined || !isRecord(value)) return undefined
  if (typeof value.since !== "string" || value.since === "") return undefined
  const joined = stringsOf(value.joined)
  const names = stringRecordOf(value.names)
  const direct = stringsOf(value.direct)
  const encrypted = stringsOf(value.encrypted)
  const threads = booleanRecordOf(value.threads)
  if (
    joined === undefined ||
    names === undefined ||
    direct === undefined ||
    encrypted === undefined ||
    threads === undefined
  ) {
    return undefined
  }
  return { since: value.since, joined, names, direct, encrypted, threads }
}

export function cursorJson(cursor: MatrixCursor): ConnectorJson {
  return json({
    since: cursor.since,
    joined: cursor.joined,
    names: cursor.names,
    direct: cursor.direct,
    encrypted: cursor.encrypted,
    threads: cursor.threads,
  })
}
