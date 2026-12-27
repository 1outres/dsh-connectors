import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { oneLine, untrusted } from "../../../mail/library"

export const truncate = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text

export const snippet = (text: string, max: number) => truncate(oneLine(text), max)

export const propertyLine = (name: string, value: string, max = 300) =>
  `- ${oneLine(name)}: ${snippet(value, max)}`

export const linesText = (label: string, lines: readonly string[], empty: string) =>
  lines.length === 0 ? empty : untrusted(label, lines.join("\n"))

export const moreText = (hasMore: boolean, nextCursor: string | null | undefined, what: string) =>
  hasMore
    ? `More ${what}; call again with start_cursor ${nextCursor ?? "from the last answer"}.`
    : `That is all the ${what}.`

export const paginationData = (list: {
  readonly next_cursor: string | null
  readonly has_more: boolean
  readonly request_status?:
    | { readonly type: string; readonly incomplete_reason?: string }
    | undefined
}): ConnectorJson => ({
  hasMore: list.has_more,
  nextCursor: list.next_cursor,
  ...(list.request_status === undefined
    ? {}
    : {
        status: list.request_status.type,
        ...(list.request_status.incomplete_reason === undefined
          ? {}
          : { incompleteReason: list.request_status.incomplete_reason }),
      }),
})

const NOTE_ROOM = 180

export function fittedText(
  label: string,
  body: string,
  offset: number,
  room: number,
  again: (next: number) => string,
): { readonly text: string; readonly shown: number } {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > body.length) {
    throw new Error(`offset must be from 0 to ${body.length}, the length of the text`)
  }
  const space = room - untrusted(label, "").length - NOTE_ROOM
  if (space < 1) throw new Error("the result has no room for the text")
  const part = body.slice(offset, offset + space)
  const next = offset + part.length
  const framed = untrusted(label, part)
  return {
    text:
      next < body.length
        ? `${framed}\n[${body.length - next} more characters: ${again(next)}]`
        : framed,
    shown: part.length,
  }
}
