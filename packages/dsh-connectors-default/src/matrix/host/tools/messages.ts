import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { json as asJson } from "../../../mail/library"
import { accessOf, type MatrixAccess } from "../access"
import {
  editMessageContent,
  isTextMsgType,
  reactionContent,
  textMessageContent,
} from "../model/content"
import { requireEventId, requireRoomId, requireUserId } from "../model/ids"
import {
  approvedSnapshotOf,
  recheckRoom,
  recheckTarget,
  requireNotRedacted,
  requireThreadRoot,
  roomFactOf,
  roomPreviewField,
  type SendSnapshot,
  sendSnapshotSchema,
  snapshotOf,
  type TargetFact,
  type TargetOnlySnapshot,
  targetFactOfEvent,
  targetOnlySnapshotSchema,
  targetPreviewFields,
} from "./facts"
import { relationOfArgs, tool } from "./kit"

export interface WritingOptions {
  readonly newId: () => string
}

const CONTROL = /[\p{Cc}\p{Cf}]/u

function mentionsOf(value: readonly string[] | undefined): readonly string[] {
  return value === undefined ? [] : value.map(requireUserId)
}

function mentionFields(
  ids: readonly string[],
): { readonly label: string; readonly value: string }[] {
  return ids.length === 0 ? [] : [{ label: "Mentions (notified)", value: ids.join(", ") }]
}

function textOf(args: { readonly text: string }): string {
  if (args.text.trim() === "") throw new Error("text must not be blank")
  return args.text
}

function keyOf(key: string): string {
  if (key.length < 1 || key.length > 64) throw new Error("key must be 1 to 64 characters")
  if (key.trim() === "" || CONTROL.test(key))
    throw new Error("key must not be blank or have control characters")
  return key
}

function requireEditableTarget(target: TargetFact, me: string): void {
  requireNotRedacted(target, "the message")
  if (target.type !== "m.room.message") throw new Error("only text messages can be edited")
  if (target.sender !== me) throw new Error("you can only edit messages sent by this account")
  if (!isTextMsgType(target.msgtype ?? undefined)) {
    throw new Error("only text messages can be edited")
  }
  if (target.rel_type === "m.replace") throw new Error("an edit event cannot be edited")
}

export function messageTools(options: WritingOptions): ConnectorTool<MatrixAccess, undefined>[] {
  return [
    tool({
      name: "send_message",
      description:
        "Send a message to a Matrix room. The text is Markdown converted to Matrix HTML. Give reply_to_event_id or thread_root_event_id to reply or reply in a thread. Mentions are sent only when you pass them. It asks before sending.",
      parameters: {
        room_id: { type: "string", required: true, description: "The room id." },
        text: { type: "string", required: true, description: "The message text, in Markdown." },
        reply_to_event_id: {
          type: "string",
          description: "Reply to this event id.",
        },
        thread_root_event_id: {
          type: "string",
          description: "Send in the thread of this root event id.",
        },
        mentions: {
          type: "array",
          items: { type: "string" },
          description: "User ids to notify with this message.",
        },
      },
      permission: { default: "ask" },
      exclusive: "send",
      snapshot: async (args, run) => {
        const access = accessOf(run)
        const roomId = requireRoomId(args.room_id)
        textOf(args)
        mentionsOf(args.mentions)
        const room = await roomFactOf(access, roomId, run.signal)
        const replyTo =
          args.reply_to_event_id === undefined
            ? null
            : await targetFactOfEvent(
                access,
                roomId,
                requireEventId(args.reply_to_event_id),
                run.signal,
              )
        if (replyTo !== null) requireNotRedacted(replyTo, "the reply target")
        const threadRoot =
          args.thread_root_event_id === undefined
            ? null
            : await targetFactOfEvent(
                access,
                roomId,
                requireEventId(args.thread_root_event_id),
                run.signal,
              )
        if (threadRoot !== null) requireThreadRoot(threadRoot)
        const snapshot: SendSnapshot = { room, reply_to: replyTo, thread_root: threadRoot }
        return asJson(snapshot)
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(sendSnapshotSchema, snapshot)
        return {
          title: "Send this Matrix message?",
          fields: [
            roomPreviewField(shown.room),
            ...(shown.reply_to === null ? [] : targetPreviewFields("Reply to", shown.reply_to)),
            ...(shown.thread_root === null
              ? []
              : targetPreviewFields("Thread root", shown.thread_root)),
            ...mentionFields(mentionsOf(args.mentions)),
          ],
          body: args.text,
        }
      },
      async recheck(_args, run) {
        const shown = approvedSnapshotOf(sendSnapshotSchema, run)
        const access = accessOf(run)
        await recheckRoom(access, shown.room.room_id, run.signal)
        if (shown.reply_to !== null) {
          await recheckTarget(access, shown.room.room_id, shown.reply_to, run.signal)
        }
        if (shown.thread_root !== null) {
          await recheckTarget(access, shown.room.room_id, shown.thread_root, run.signal)
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const shown = approvedSnapshotOf(sendSnapshotSchema, run)
        const access = accessOf(run)
        const roomId = requireRoomId(args.room_id)
        const content = textMessageContent(textOf(args), mentionsOf(args.mentions))
        const relation = relationOfArgs(
          args.reply_to_event_id === undefined ? undefined : requireEventId(args.reply_to_event_id),
          args.thread_root_event_id === undefined
            ? undefined
            : requireEventId(args.thread_root_event_id),
        )
        if (relation !== undefined) content["m.relates_to"] = relation
        const sent = await access.client.sendEvent(
          roomId,
          "m.room.message",
          options.newId(),
          asJson(content),
          run.signal,
        )
        return {
          text: `Sent ${sent.event_id} to ${shown.room.name ?? roomId}.`,
          data: asJson({
            event_id: sent.event_id,
            room_id: roomId,
            reply_to_event_id: args.reply_to_event_id ?? null,
            thread_root_event_id: args.thread_root_event_id ?? null,
          }),
        }
      },
    }),
    tool({
      name: "edit_message",
      description:
        "Edit a text message this account sent in a Matrix room. The new text is Markdown converted to Matrix HTML. It asks before changing the message.",
      parameters: {
        room_id: { type: "string", required: true, description: "The room id." },
        event_id: { type: "string", required: true, description: "The message event id." },
        text: { type: "string", required: true, description: "The new text, in Markdown." },
        mentions: {
          type: "array",
          items: { type: "string" },
          description: "The final mentions; without this, the mentions stay the same.",
        },
      },
      permission: { default: "ask" },
      exclusive: "send",
      snapshot: async (args, run) => {
        const access = accessOf(run)
        const roomId = requireRoomId(args.room_id)
        const eventId = requireEventId(args.event_id)
        textOf(args)
        mentionsOf(args.mentions)
        const room = await roomFactOf(access, roomId, run.signal)
        const target = await targetFactOfEvent(access, roomId, eventId, run.signal)
        requireEditableTarget(target, access.me)
        const snapshot: TargetOnlySnapshot = { room, target }
        return asJson(snapshot)
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(targetOnlySnapshotSchema, snapshot)
        const finalMentions = args.mentions ?? shown.target.mentions
        const original = new Set(shown.target.mentions)
        const newMentions = finalMentions.filter((id) => !original.has(id))
        return {
          title: "Edit this Matrix message?",
          fields: [
            roomPreviewField(shown.room),
            ...targetPreviewFields("Original", shown.target),
            ...mentionFields(newMentions),
          ],
          body: args.text,
        }
      },
      async recheck(_args, run) {
        const shown = approvedSnapshotOf(targetOnlySnapshotSchema, run)
        const access = accessOf(run)
        await recheckRoom(access, shown.room.room_id, run.signal)
        await recheckTarget(access, shown.room.room_id, shown.target, run.signal)
        return { proceed: true }
      },
      async execute(args, run) {
        const shown = approvedSnapshotOf(targetOnlySnapshotSchema, run)
        const access = accessOf(run)
        const roomId = requireRoomId(args.room_id)
        const eventId = requireEventId(args.event_id)
        const msgtype = shown.target.msgtype ?? undefined
        if (!isTextMsgType(msgtype)) throw new Error("only text messages can be edited")
        const finalMentions =
          args.mentions === undefined ? shown.target.mentions : mentionsOf(args.mentions)
        const content = editMessageContent(
          msgtype,
          eventId,
          textOf(args),
          finalMentions,
          shown.target.mentions,
        )
        const sent = await access.client.sendEvent(
          roomId,
          "m.room.message",
          options.newId(),
          asJson(content),
          run.signal,
        )
        return {
          text: `Edited ${eventId} with ${sent.event_id} in ${shown.room.name ?? roomId}.`,
          data: asJson({
            event_id: eventId,
            edit_event_id: sent.event_id,
            room_id: roomId,
          }),
        }
      },
    }),
    tool({
      name: "redact_message",
      description:
        "Remove the content of a Matrix event for everyone in the room. This cannot be undone. It asks before removing.",
      parameters: {
        room_id: { type: "string", required: true, description: "The room id." },
        event_id: { type: "string", required: true, description: "The event id to remove." },
        reason: { type: "string", description: "Why the event is removed." },
      },
      permission: { default: "ask" },
      exclusive: "send",
      snapshot: async (args, run) => {
        const access = accessOf(run)
        const roomId = requireRoomId(args.room_id)
        const eventId = requireEventId(args.event_id)
        const room = await roomFactOf(access, roomId, run.signal)
        const target = await targetFactOfEvent(access, roomId, eventId, run.signal)
        requireNotRedacted(target, "the event")
        const snapshot: TargetOnlySnapshot = { room, target }
        return asJson(snapshot)
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(targetOnlySnapshotSchema, snapshot)
        return {
          title: "Redact this Matrix message?",
          fields: [
            roomPreviewField(shown.room),
            ...targetPreviewFields("Message", shown.target),
            ...(args.reason === undefined ? [] : [{ label: "Reason", value: args.reason }]),
            { label: "Note", value: "Redaction cannot be undone." },
          ],
        }
      },
      async recheck(_args, run) {
        const shown = approvedSnapshotOf(targetOnlySnapshotSchema, run)
        const access = accessOf(run)
        await recheckRoom(access, shown.room.room_id, run.signal)
        await recheckTarget(access, shown.room.room_id, shown.target, run.signal)
        return { proceed: true }
      },
      async execute(args, run) {
        const shown = approvedSnapshotOf(targetOnlySnapshotSchema, run)
        const access = accessOf(run)
        const roomId = requireRoomId(args.room_id)
        const eventId = requireEventId(args.event_id)
        const reason =
          args.reason === undefined || args.reason.trim() === "" ? undefined : args.reason
        const sent = await access.client.redact(
          roomId,
          eventId,
          options.newId(),
          reason,
          run.signal,
        )
        return {
          text: `Redacted ${eventId} with ${sent.event_id} in ${shown.room.name ?? roomId}.`,
          data: asJson({
            event_id: eventId,
            redaction_event_id: sent.event_id,
            room_id: roomId,
          }),
        }
      },
    }),
    tool({
      name: "react",
      description: "Add an emoji reaction to a Matrix event. It asks before adding the reaction.",
      parameters: {
        room_id: { type: "string", required: true, description: "The room id." },
        event_id: { type: "string", required: true, description: "The event id." },
        key: {
          type: "string",
          required: true,
          description: "The reaction, such as an emoji, from 1 to 64 characters.",
        },
      },
      permission: { default: "ask" },
      exclusive: "send",
      snapshot: async (args, run) => {
        const access = accessOf(run)
        const roomId = requireRoomId(args.room_id)
        const eventId = requireEventId(args.event_id)
        keyOf(args.key)
        const room = await roomFactOf(access, roomId, run.signal)
        const target = await targetFactOfEvent(access, roomId, eventId, run.signal)
        requireNotRedacted(target, "the event")
        const snapshot: TargetOnlySnapshot = { room, target }
        return asJson(snapshot)
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(targetOnlySnapshotSchema, snapshot)
        return {
          title: "React to this Matrix message?",
          fields: [
            roomPreviewField(shown.room),
            ...targetPreviewFields("Message", shown.target),
            { label: "Reaction", value: args.key },
          ],
        }
      },
      async recheck(_args, run) {
        const shown = approvedSnapshotOf(targetOnlySnapshotSchema, run)
        const access = accessOf(run)
        await recheckRoom(access, shown.room.room_id, run.signal)
        await recheckTarget(access, shown.room.room_id, shown.target, run.signal)
        return { proceed: true }
      },
      async execute(args, run) {
        const shown = approvedSnapshotOf(targetOnlySnapshotSchema, run)
        const access = accessOf(run)
        const roomId = requireRoomId(args.room_id)
        const eventId = requireEventId(args.event_id)
        const key = keyOf(args.key)
        const sent = await access.client.sendEvent(
          roomId,
          "m.reaction",
          options.newId(),
          asJson(reactionContent(eventId, key)),
          run.signal,
        )
        return {
          text: `Added ${key} to ${eventId} with ${sent.event_id} in ${shown.room.name ?? roomId}.`,
          data: asJson({
            event_id: eventId,
            reaction_event_id: sent.event_id,
            key,
            room_id: roomId,
          }),
        }
      },
    }),
  ]
}
