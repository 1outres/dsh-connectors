import type {
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorPoll,
  ConnectorSettingValues,
} from "@loutres/dsh-connectors/contract"
import { json as asJson } from "../../mail/library"
import type { MatrixAccess } from "./access"
import type { Sync, SyncJoinedRoom } from "./matrix/answers"
import { MatrixError } from "./matrix/failure"
import { directRoomsOf, parseDirect } from "./model/direct"
import type { MatrixEvent } from "./model/event"
import {
  cursorJson,
  cursorOf,
  type MatrixCursor,
  MESSAGE_DIRECT,
  MESSAGE_MENTION,
  MESSAGE_ROOM,
  MESSAGE_THREAD_REPLY,
  mentionsUser,
  messageKindOf,
  ROOM_INVITE,
  threadRootOf,
} from "./model/events"
import { isRecord, recordField, stringField } from "./model/fields"
import { parseInvite } from "./model/invite"
import { coversInvite, coversRoom, roomScopeOf, sendsEveryMessage } from "./model/scope"
import { snippetOf } from "./model/text"

export const POLL_INTERVAL_MS = 30_000

const SUMMARY_CHARS = 200
const MAX_THREADS = 200
const THREAD_SCAN_MAX = 200
const THREAD_PAGE_SIZE = 100

const BASELINE_FILTER = JSON.stringify({
  presence: { not_types: ["*"] },
  account_data: { types: ["m.direct"] },
  room: {
    timeline: { not_types: ["*"] },
    state: { lazy_load_members: true },
    ephemeral: { not_types: ["*"] },
    account_data: { not_types: ["*"] },
  },
})

const INCREMENTAL_FILTER = JSON.stringify({
  presence: { not_types: ["*"] },
  account_data: { types: ["m.direct"] },
  room: {
    timeline: {
      limit: 100,
      types: ["m.room.message", "m.room.name", "m.room.encryption"],
    },
    state: { lazy_load_members: true },
    ephemeral: { not_types: ["*"] },
    account_data: { not_types: ["*"] },
  },
})

const BROKEN_CURSOR_GAP =
  "The saved sync position was not valid. The room state was read again, so some events may be missing."
const BAD_SINCE_GAP =
  "The homeserver did not accept the last sync position. The room state was read again, so some events may be missing."
const LIMITED_GAP =
  "Some new messages were skipped because a room returned more than 100 new messages."

function sortedStrings(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
}

function sortedRecord(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  )
}

function remember(cache: Map<string, boolean>, rootId: string, relevant: boolean): void {
  cache.delete(rootId)
  cache.set(rootId, relevant)
  while (cache.size > MAX_THREADS) {
    const first = cache.keys().next().value
    if (first === undefined) break
    cache.delete(first)
  }
}

function threadRecord(cache: Map<string, boolean>): Record<string, boolean> {
  return Object.fromEntries([...cache.entries()].slice(-MAX_THREADS))
}

async function inspectThread(
  access: MatrixAccess,
  roomId: string,
  rootId: string,
  me: string,
  signal: AbortSignal,
): Promise<boolean> {
  const root = await access.client.event(roomId, rootId, signal)
  if (root.sender === me || mentionsUser(root, me)) return true
  const unsigned = isRecord(root.unsigned) ? root.unsigned : undefined
  const relations = unsigned === undefined ? undefined : recordField(unsigned, "m.relations")
  const thread = relations === undefined ? undefined : recordField(relations, "m.thread")
  if (thread?.current_user_participated === true) return true
  let from: string | undefined
  let seen = 0
  while (seen < THREAD_SCAN_MAX) {
    const page = await access.client.relations(
      roomId,
      rootId,
      "m.thread",
      {
        ...(from === undefined ? {} : { from }),
        limit: THREAD_PAGE_SIZE,
      },
      signal,
    )
    for (const reply of page.chunk) {
      if (reply.sender === me || mentionsUser(reply, me)) return true
    }
    seen += page.chunk.length
    if (page.chunk.length === 0 || page.next_batch === undefined) break
    from = page.next_batch
  }
  return false
}

async function threadRelevantFor(
  access: MatrixAccess,
  roomId: string,
  rootId: string,
  candidate: MatrixEvent,
  me: string,
  cache: Map<string, boolean>,
  signal: AbortSignal,
): Promise<boolean> {
  if (candidate.sender === me || mentionsUser(candidate, me)) {
    remember(cache, rootId, true)
    return true
  }
  const cached = cache.get(rootId)
  if (cached !== undefined) return cached
  const relevant = await inspectThread(access, roomId, rootId, me, signal)
  remember(cache, rootId, relevant)
  return relevant
}

function directOf(sync: Sync): readonly string[] | undefined {
  const event = sync.account_data?.events.find((item) => item.type === "m.direct")
  if (event === undefined) return undefined
  const parsed = parseDirect(event.content)
  return parsed === undefined ? undefined : directRoomsOf(parsed)
}

function applyName(roomId: string, event: MatrixEvent, names: Record<string, string>): void {
  if (event.type !== "m.room.name") return
  const name = stringField(event.content, "name")
  if (name === undefined || name === "") delete names[roomId]
  else names[roomId] = name
}

function applyEncryption(roomId: string, event: MatrixEvent, encrypted: Set<string>): void {
  if (event.type === "m.room.encryption") encrypted.add(roomId)
}

function applyRoomEvents(
  roomId: string,
  room: SyncJoinedRoom,
  names: Record<string, string>,
  encrypted: Set<string>,
): void {
  for (const event of room.state?.events ?? []) {
    applyName(roomId, event, names)
    applyEncryption(roomId, event, encrypted)
  }
  for (const event of room.timeline?.events ?? []) {
    applyName(roomId, event, names)
    applyEncryption(roomId, event, encrypted)
  }
}

function messageLabelOf(kind: string): string {
  switch (kind) {
    case MESSAGE_MENTION:
      return "Mention"
    case MESSAGE_THREAD_REPLY:
      return "Thread reply"
    default:
      return "Message"
  }
}

function eventSummary(kind: string, sender: string, roomName: string, body: string): string {
  if (kind === MESSAGE_DIRECT) {
    return snippetOf(`Direct message from ${sender}: ${body}`, SUMMARY_CHARS)
  }
  return snippetOf(`${messageLabelOf(kind)} from ${sender} in ${roomName}: ${body}`, SUMMARY_CHARS)
}

function messageEventOf(
  roomId: string,
  event: MatrixEvent,
  kind: string,
  names: Record<string, string>,
  direct: boolean,
  mentioned: boolean,
  me: string,
): ConnectorEvent {
  const root = threadRootOf(event)
  const eventId = event.event_id ?? ""
  const sender = event.sender
  const roomName = names[roomId] ?? roomId
  const body =
    stringField(event.content, "body") || stringField(event.content, "msgtype") || "message"
  const summary = eventSummary(kind, sender, roomName, body)
  return {
    key: `matrix:${roomId}:${eventId}`,
    kind,
    occurredAt: event.origin_server_ts ?? 0,
    summary,
    ref: asJson({
      room_id: roomId,
      event_id: eventId,
      sender,
      direct,
      mentioned,
      ...(root === undefined ? {} : { thread_root_id: root }),
    }),
    ...(sender === me ? { own: true } : {}),
  }
}

function inviteEventsOf(
  sync: Sync,
  since: string,
  me: string,
  now: () => number,
): ConnectorEvent[] {
  const events: ConnectorEvent[] = []
  for (const [roomId, invited] of Object.entries(sync.rooms?.invite ?? {})) {
    const invite = parseInvite(roomId, invited.invite_state?.events ?? [], me)
    const name = invite.name ?? roomId
    const by = invite.inviter === null ? "" : ` by ${invite.inviter}`
    events.push({
      key: `matrix:invite:${roomId}:${since}`,
      kind: ROOM_INVITE,
      occurredAt: now(),
      summary: snippetOf(`Invited to ${name}${by}`, SUMMARY_CHARS),
      ref: asJson({
        room_id: roomId,
        sender: invite.inviter,
        ...(invite.isDirect ? { is_direct: true } : {}),
      }),
    })
  }
  return events
}

async function baselinePoll(
  access: MatrixAccess,
  signal: AbortSignal,
  gap: string | undefined,
): Promise<ConnectorPoll> {
  const sync = await access.client.sync({ filter: BASELINE_FILTER }, signal)
  const joined: string[] = []
  const encrypted = new Set<string>()
  const names: Record<string, string> = {}
  for (const [roomId, room] of Object.entries(sync.rooms?.join ?? {})) {
    joined.push(roomId)
    applyRoomEvents(roomId, room, names, encrypted)
  }
  const cursor: MatrixCursor = {
    since: sync.next_batch,
    joined: sortedStrings(joined),
    names: sortedRecord(names),
    direct: sortedStrings(directOf(sync) ?? []),
    encrypted: sortedStrings(encrypted),
    threads: {},
  }
  return {
    events: [],
    cursor: cursorJson(cursor),
    ...(gap === undefined ? {} : { gap }),
  }
}

function eventInScope(event: ConnectorEvent, settings: ConnectorSettingValues): boolean {
  const roomId = isRecord(event.ref) ? stringField(event.ref, "room_id") : undefined
  if (roomId === undefined) throw new Error("a Matrix event has no room id")
  const scope = roomScopeOf(settings)
  if (event.kind === MESSAGE_ROOM && !sendsEveryMessage(scope, roomId)) return false
  return event.kind === ROOM_INVITE
    ? coversInvite(scope, roomId)
    : coversRoom(scope, roomId, isRecord(event.ref) && event.ref.direct === true)
}

export interface MatrixEventsOptions {
  readonly now: () => number
}

export function matrixEvents(options: MatrixEventsOptions): ConnectorEventSource<MatrixAccess> {
  return {
    kinds: [
      {
        kind: MESSAGE_MENTION,
        label: { en: "Mentioned in a room", ja: "ルームでメンションされた" },
      },
      {
        kind: MESSAGE_DIRECT,
        label: { en: "Direct message", ja: "ダイレクトメッセージ" },
      },
      {
        kind: MESSAGE_THREAD_REPLY,
        label: { en: "Thread reply", ja: "スレッドの返信" },
      },
      {
        kind: MESSAGE_ROOM,
        label: { en: "Other message in a room", ja: "ルームのそのほかの発言" },
      },
      {
        kind: ROOM_INVITE,
        label: { en: "Invited to a room", ja: "ルームへの招待" },
      },
    ],
    urgency: "batched",
    intervalMs: POLL_INTERVAL_MS,
    inScope: eventInScope,
    async poll(source, value) {
      const access = source.connection.access
      const cursor = cursorOf(value)
      if (cursor === undefined) {
        return baselinePoll(
          access,
          source.signal,
          value === undefined ? undefined : BROKEN_CURSOR_GAP,
        )
      }
      let sync: Sync
      try {
        sync = await access.client.sync(
          { filter: INCREMENTAL_FILTER, since: cursor.since },
          source.signal,
        )
      } catch (error) {
        if (error instanceof MatrixError && error.failure.kind === "invalid") {
          return baselinePoll(access, source.signal, BAD_SINCE_GAP)
        }
        throw error
      }
      const me = access.me
      const leaving = new Set(Object.keys(sync.rooms?.leave ?? {}))
      const remaining = new Set(cursor.joined.filter((roomId) => !leaving.has(roomId)))
      const joined = new Set(remaining)
      const newRooms = new Set<string>()
      for (const roomId of Object.keys(sync.rooms?.join ?? {})) {
        if (!remaining.has(roomId)) newRooms.add(roomId)
        joined.add(roomId)
      }
      const names: Record<string, string> = {}
      for (const [roomId, name] of Object.entries(cursor.names)) {
        if (!leaving.has(roomId)) names[roomId] = name
      }
      const encrypted = new Set(cursor.encrypted.filter((roomId) => !leaving.has(roomId)))
      const directUpdate = directOf(sync)
      const direct = sortedStrings(
        (directUpdate ?? cursor.direct).filter((roomId) => !leaving.has(roomId)),
      )
      const directSet = new Set(direct)
      for (const [roomId, room] of Object.entries(sync.rooms?.join ?? {})) {
        applyRoomEvents(roomId, room, names, encrypted)
      }
      const threadCache = new Map(Object.entries(cursor.threads))
      const events: ConnectorEvent[] = []
      let limited = false
      for (const [roomId, room] of Object.entries(sync.rooms?.join ?? {})) {
        if (room.timeline?.limited === true) limited = true
        if (newRooms.has(roomId) || encrypted.has(roomId)) continue
        if (!joined.has(roomId)) continue
        const isDirect = directSet.has(roomId)
        for (const event of room.timeline?.events ?? []) {
          if (event.type !== "m.room.message" || event.event_id === undefined) continue
          const mentioned = mentionsUser(event, me)
          const root = threadRootOf(event)
          if (root !== undefined) {
            if (event.sender === me || mentioned) remember(threadCache, root, true)
          } else if (event.sender === me || mentioned) {
            remember(threadCache, event.event_id, true)
          }
          const threadRelevant =
            root === undefined
              ? false
              : await threadRelevantFor(access, roomId, root, event, me, threadCache, source.signal)
          const kind = messageKindOf(event, { me, direct: isDirect, threadRelevant })
          if (kind === undefined) continue
          events.push(messageEventOf(roomId, event, kind, names, isDirect, mentioned, me))
        }
      }
      events.push(...inviteEventsOf(sync, cursor.since, me, options.now))
      const gap = limited ? LIMITED_GAP : undefined
      const next: MatrixCursor = {
        since: sync.next_batch,
        joined: sortedStrings(joined),
        names: sortedRecord(names),
        direct: sortedStrings(direct),
        encrypted: sortedStrings(encrypted),
        threads: threadRecord(threadCache),
      }
      return {
        events,
        cursor: cursorJson(next),
        ...(gap === undefined ? {} : { gap }),
      }
    },
  }
}
