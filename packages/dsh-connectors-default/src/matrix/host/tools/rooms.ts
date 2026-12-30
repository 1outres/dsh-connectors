import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { json as asJson } from "../../../mail/library"
import { accessOf, type MatrixAccess } from "../access"
import { type DirectMap, parseDirect, withDirectRoom, withoutDirectRoom } from "../model/direct"
import {
  isRoomId,
  requireRoomId,
  requireRoomIdOrAlias,
  requireUserId,
  requireViaList,
} from "../model/ids"
import { type MatrixInvite, parseInvite } from "../model/invite"
import {
  approvedSnapshotOf,
  recheckRoom,
  roomEncrypted,
  roomFactOf,
  roomFactSchema,
  roomPreviewField,
  snapshotOf,
} from "./facts"
import { tool } from "./kit"
import { outOfScopeNotes, requireInviteInScope, requireNewRoomsInScope } from "./scope"

const inviteSchema = z.object({
  room_id: z.string(),
  name: z.string().nullable(),
  aliases: z.array(z.string()),
  inviter: z.string().nullable(),
  is_direct: z.boolean(),
  encrypted: z.boolean(),
})

const joinSnapshotSchema = z.object({
  target: z.string(),
  via: z.array(z.string()),
  invite: inviteSchema.nullable(),
})

const leaveSnapshotSchema = z.object({
  room: roomFactSchema,
})

type InviteFact = z.infer<typeof inviteSchema>
type JoinSnapshot = z.infer<typeof joinSnapshotSchema>

function joinInspectFilter(roomId: string): string {
  return JSON.stringify({
    presence: { not_types: ["*"] },
    account_data: { not_types: ["*"] },
    room: {
      rooms: [roomId],
      timeline: { not_types: ["*"] },
      state: {
        types: ["m.room.member", "m.room.name", "m.room.canonical_alias", "m.room.encryption"],
      },
      ephemeral: { not_types: ["*"] },
      account_data: { not_types: ["*"] },
    },
  })
}

function inviteFactOf(
  roomId: string,
  events: Parameters<typeof parseInvite>[1],
  me: string,
): InviteFact {
  const invite: MatrixInvite = parseInvite(roomId, events, me)
  return {
    room_id: invite.roomId,
    name: invite.name,
    aliases: [...invite.aliases],
    inviter: invite.inviter,
    is_direct: invite.isDirect,
    encrypted: invite.encrypted,
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function directContentOf(map: DirectMap): Record<string, unknown> {
  const content: Record<string, unknown> = {}
  for (const [userId, rooms] of Object.entries(map)) content[userId] = [...rooms]
  return content
}

type DirectRead =
  { readonly ok: true; readonly map: DirectMap } | { readonly ok: false; readonly note: string }

async function readDirect(access: MatrixAccess, signal: AbortSignal): Promise<DirectRead> {
  let content: Record<string, unknown> | undefined
  try {
    content = await access.client.accountData(access.me, "m.direct", signal)
  } catch (error) {
    return {
      ok: false,
      note: `Your direct chats could not be read, so they were not updated (${errorText(error)}).`,
    }
  }
  if (content === undefined) return { ok: true, map: {} }
  const parsed = parseDirect(content)
  if (parsed === undefined) {
    return {
      ok: false,
      note: "Your direct chats were not in the expected shape, so they were not updated.",
    }
  }
  return { ok: true, map: parsed }
}

async function addDirectRoom(
  access: MatrixAccess,
  roomId: string,
  peer: string,
  signal: AbortSignal,
): Promise<string | null> {
  const read = await readDirect(access, signal)
  if (!read.ok) return read.note
  const next = withDirectRoom(read.map, peer, roomId)
  if (next === read.map) return null
  try {
    await access.client.setAccountData(access.me, "m.direct", directContentOf(next), signal)
  } catch (error) {
    return `Your direct chats could not be updated (${errorText(error)}).`
  }
  return null
}

async function removeDirectRoom(
  access: MatrixAccess,
  roomId: string,
  signal: AbortSignal,
): Promise<string | null> {
  const read = await readDirect(access, signal)
  if (!read.ok) return read.note
  const present = Object.values(read.map).some((rooms) => rooms.includes(roomId))
  if (!present) return null
  try {
    await access.client.setAccountData(
      access.me,
      "m.direct",
      directContentOf(withoutDirectRoom(read.map, roomId)),
      signal,
    )
  } catch (error) {
    return `Your direct chats could not be updated (${errorText(error)}).`
  }
  return null
}

interface EncryptionState {
  readonly encrypted: boolean | null
  readonly note: string | null
}

async function encryptionStateOf(
  access: MatrixAccess,
  roomId: string,
  signal: AbortSignal,
): Promise<EncryptionState> {
  try {
    const encrypted = await roomEncrypted(access, roomId, signal)
    return {
      encrypted,
      note: encrypted
        ? "This room is end-to-end encrypted. Its messages are not sent as events."
        : null,
    }
  } catch {
    return {
      encrypted: null,
      note: "The encryption state of the room could not be checked.",
    }
  }
}

function textOf(head: string, notes: readonly string[]): string {
  return [head, ...notes].join("\n")
}

function inviteFields(invite: InviteFact): { readonly label: string; readonly value: string }[] {
  return [
    ...(invite.name === null ? [] : [{ label: "Room", value: invite.name }]),
    ...(invite.aliases.length === 0
      ? []
      : [{ label: "Aliases", value: invite.aliases.join(", ") }]),
    ...(invite.inviter === null ? [] : [{ label: "Invited by", value: invite.inviter }]),
    ...(invite.is_direct ? [{ label: "Direct chat", value: "yes" }] : []),
    ...(invite.encrypted ? [{ label: "Encrypted", value: "yes" }] : []),
  ]
}

function directNoteForJoin(shown: JoinSnapshot): string | null {
  const invite = shown.invite
  if (invite === null || !invite.is_direct) return null
  if (invite.inviter === null) {
    return "The direct chat list was not updated because the inviter was not in the invite."
  }
  return null
}

export function roomTools(): ConnectorTool<MatrixAccess, undefined>[] {
  return [
    tool({
      name: "join_room",
      description:
        "Join a Matrix room by id or alias, or accept an invitation. For a room id, the invitation is read first. It asks before joining.",
      parameters: {
        room_id_or_alias: {
          type: "string",
          required: true,
          description: "A room id or a room alias.",
        },
        via: {
          type: "array",
          items: { type: "string" },
          description: "Server names to ask for the room, in order.",
        },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const access = accessOf(run)
        const target = requireRoomIdOrAlias(args.room_id_or_alias)
        requireInviteInScope(run, target)
        const via = args.via === undefined ? [] : requireViaList(args.via)
        let invite: InviteFact | null = null
        if (isRoomId(target)) {
          const synced = await access.client.sync({ filter: joinInspectFilter(target) }, run.signal)
          if (synced.rooms?.join?.[target] !== undefined) {
            throw new Error(`You are already in the Matrix room ${target}.`)
          }
          const invited = synced.rooms?.invite?.[target]
          if (invited !== undefined) {
            invite = inviteFactOf(target, invited.invite_state?.events ?? [], access.me)
          }
        }
        const snapshot: JoinSnapshot = { target, via, invite }
        return asJson(snapshot)
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(joinSnapshotSchema, snapshot)
        const fields = [
          { label: "Target", value: shown.target },
          ...(shown.via.length === 0 ? [] : [{ label: "Via", value: shown.via.join(", ") }]),
          ...(shown.invite === null ? [] : inviteFields(shown.invite)),
          ...(shown.invite === null && isRoomId(shown.target)
            ? [{ label: "Invite", value: "none found" }]
            : []),
          {
            label: "Note",
            value: "Messages in an end-to-end encrypted room are not sent as events.",
          },
        ]
        return { title: "Join this Matrix room?", fields }
      },
      async execute(_args, run) {
        const shown = approvedSnapshotOf(joinSnapshotSchema, run)
        requireInviteInScope(run, shown.target)
        const access = accessOf(run)
        const via = shown.via.length === 0 ? undefined : shown.via
        const roomId = await access.client.join(shown.target, via, run.signal)
        const notes: string[] = []
        const encryption = await encryptionStateOf(access, roomId, run.signal)
        if (encryption.note !== null) notes.push(encryption.note)
        const invite = shown.invite
        let direct = false
        if (invite?.is_direct) {
          const missing = directNoteForJoin(shown)
          if (missing !== null) {
            notes.push(missing)
          } else if (invite.inviter !== null) {
            direct = true
            const note = await addDirectRoom(access, roomId, invite.inviter, run.signal)
            if (note !== null) notes.push(note)
          }
        }
        notes.push(...outOfScopeNotes(run, roomId, direct))
        return {
          text: textOf(`Joined ${roomId}.`, notes),
          data: asJson({
            room_id: roomId,
            name: invite?.name ?? null,
            encrypted: encryption.encrypted,
            direct,
            notes,
          }),
        }
      },
    }),
    tool({
      name: "leave_room",
      description: "Leave a Matrix room. It asks before leaving.",
      parameters: {
        room_id: { type: "string", required: true, description: "The room id." },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const room = await roomFactOf(run, requireRoomId(args.room_id), { allowEncrypted: true })
        return asJson({ room })
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(leaveSnapshotSchema, snapshot)
        return {
          title: "Leave this Matrix room?",
          fields: [
            roomPreviewField(shown.room),
            {
              label: "Note",
              value: "Messages from this room will no longer be sent as events.",
            },
          ],
        }
      },
      async recheck(_args, run) {
        const shown = approvedSnapshotOf(leaveSnapshotSchema, run)
        await recheckRoom(run, shown.room.room_id, { allowEncrypted: true })
        return { proceed: true }
      },
      async execute(_args, run) {
        const shown = approvedSnapshotOf(leaveSnapshotSchema, run)
        const access = accessOf(run)
        await access.client.leave(shown.room.room_id, run.signal)
        const note = await removeDirectRoom(access, shown.room.room_id, run.signal)
        const notes = note === null ? [] : [note]
        return {
          text: textOf(`Left ${shown.room.name ?? shown.room.room_id}.`, notes),
          data: asJson({
            room_id: shown.room.room_id,
            name: shown.room.name,
            notes,
          }),
        }
      },
    }),
    tool({
      name: "create_room",
      description:
        "Create a Matrix room, optionally with a topic and people to invite. It asks before creating.",
      parameters: {
        name: { type: "string", required: true, description: "The room name." },
        topic: { type: "string", description: "The room topic." },
        public: { type: "boolean", description: "Make the room public; default false." },
        invite: {
          type: "array",
          items: { type: "string" },
          description: "User ids to invite when the room is made.",
        },
      },
      permission: { default: "ask" },
      snapshot: async (_args, run) => {
        requireNewRoomsInScope(run)
        return {}
      },
      preview: (args) => ({
        title: "Create this Matrix room?",
        fields: [
          { label: "Name", value: args.name },
          { label: "Visibility", value: args.public === true ? "public" : "private" },
          ...(args.topic === undefined ? [] : [{ label: "Topic", value: args.topic }]),
          ...(args.invite === undefined || args.invite.length === 0
            ? []
            : [{ label: "Invite", value: args.invite.join(", ") }]),
          {
            label: "Note",
            value:
              "The homeserver may encrypt this room by default. Messages in an end-to-end encrypted room are not sent as events.",
          },
        ],
      }),
      async execute(args, run) {
        requireNewRoomsInScope(run)
        const access = accessOf(run)
        if (args.name.trim() === "") throw new Error("name must not be blank")
        const invite = [...new Set((args.invite ?? []).map(requireUserId))]
        const isPublic = args.public === true
        const created = await access.client.createRoom(
          {
            name: args.name,
            ...(args.topic === undefined ? {} : { topic: args.topic }),
            preset: isPublic ? "public_chat" : "private_chat",
            visibility: isPublic ? "public" : "private",
            ...(invite.length === 0 ? {} : { invite }),
          },
          run.signal,
        )
        const encryption = await encryptionStateOf(access, created.room_id, run.signal)
        const notes = [
          ...(encryption.note === null ? [] : [encryption.note]),
          ...outOfScopeNotes(run, created.room_id, false),
        ]
        return {
          text: textOf(`Created ${created.room_id}.`, notes),
          data: asJson({
            room_id: created.room_id,
            name: args.name,
            public: isPublic,
            topic: args.topic ?? null,
            invite,
            encrypted: encryption.encrypted,
            notes,
          }),
        }
      },
    }),
    tool({
      name: "create_dm",
      description: "Create a direct message room with one Matrix user. It asks before creating.",
      parameters: {
        user_id: { type: "string", required: true, description: "The other user's id." },
      },
      permission: { default: "ask" },
      snapshot: async (_args, run) => {
        requireNewRoomsInScope(run)
        return {}
      },
      preview: (args) => ({
        title: "Create this Matrix direct chat?",
        fields: [
          { label: "User", value: args.user_id },
          {
            label: "Note",
            value:
              "The homeserver may encrypt this room by default. Messages in an end-to-end encrypted room are not sent as events.",
          },
        ],
      }),
      async execute(args, run) {
        requireNewRoomsInScope(run)
        const access = accessOf(run)
        const userId = requireUserId(args.user_id)
        const created = await access.client.createRoom(
          {
            preset: "trusted_private_chat",
            visibility: "private",
            invite: [userId],
            isDirect: true,
          },
          run.signal,
        )
        const notes: string[] = []
        const encryption = await encryptionStateOf(access, created.room_id, run.signal)
        if (encryption.note !== null) notes.push(encryption.note)
        const directNote = await addDirectRoom(access, created.room_id, userId, run.signal)
        if (directNote !== null) notes.push(directNote)
        notes.push(...outOfScopeNotes(run, created.room_id, true))
        return {
          text: textOf(`Created the direct chat ${created.room_id} with ${userId}.`, notes),
          data: asJson({
            room_id: created.room_id,
            user_id: userId,
            encrypted: encryption.encrypted,
            notes,
          }),
        }
      },
    }),
  ]
}
