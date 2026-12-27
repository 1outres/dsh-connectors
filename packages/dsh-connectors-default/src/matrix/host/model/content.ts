import { markdownToHtml } from "./markdown"

export type TextMsgType = "m.text" | "m.notice" | "m.emote"

export function isTextMsgType(value: string | undefined): value is TextMsgType {
  return value === "m.text" || value === "m.notice" || value === "m.emote"
}

function mentionContent(ids: readonly string[]): Record<string, unknown> | undefined {
  return ids.length === 0 ? undefined : { "m.mentions": { user_ids: [...ids] } }
}

function unique(ids: readonly string[]): readonly string[] {
  return [...new Set(ids)]
}

export function textMessageContent(
  text: string,
  mentions: readonly string[] = [],
): Record<string, unknown> {
  const ids = unique(mentions)
  return {
    msgtype: "m.text",
    body: text,
    format: "org.matrix.custom.html",
    formatted_body: markdownToHtml(text),
    ...(mentionContent(ids) ?? {}),
  }
}

export function editMessageContent(
  msgtype: TextMsgType,
  eventId: string,
  text: string,
  finalMentions: readonly string[],
  originalMentions: readonly string[],
): Record<string, unknown> {
  const finalIds = unique(finalMentions)
  const original = new Set(originalMentions)
  const newIds = finalIds.filter((id) => !original.has(id))
  const html = markdownToHtml(text)
  return {
    msgtype,
    body: `* ${text}`,
    format: "org.matrix.custom.html",
    formatted_body: `* ${html}`,
    "m.new_content": {
      msgtype,
      body: text,
      format: "org.matrix.custom.html",
      formatted_body: html,
      ...(mentionContent(finalIds) ?? {}),
    },
    "m.relates_to": { rel_type: "m.replace", event_id: eventId },
    ...(mentionContent(newIds) ?? {}),
  }
}

export function mediaMessageContent(input: {
  readonly kind: "m.image" | "m.video" | "m.audio" | "m.file"
  readonly body: string
  readonly url: string
  readonly contentType: string
  readonly size: number
  readonly relatesTo?: Record<string, unknown>
}): Record<string, unknown> {
  return {
    msgtype: input.kind,
    body: input.body,
    url: input.url,
    info: { mimetype: input.contentType, size: input.size },
    ...(input.relatesTo === undefined ? {} : { "m.relates_to": input.relatesTo }),
  }
}

export function reactionContent(eventId: string, key: string): Record<string, unknown> {
  return { "m.relates_to": { rel_type: "m.annotation", event_id: eventId, key } }
}
