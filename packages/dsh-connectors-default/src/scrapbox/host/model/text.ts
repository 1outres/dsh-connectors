import { untrusted } from "../../../mail/library"

const NOTE_ROOM = 200

export interface FittedPageText {
  readonly text: string
  readonly shown: number
  readonly next: number
}

export function fittedPageText(
  label: string,
  full: string,
  offset: number,
  limit: number,
  budget: number,
  again: (next: number) => string,
): FittedPageText {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > full.length) {
    throw new Error(`offset must be from 0 to ${full.length}, the length of the page text`)
  }
  const frame = untrusted(label, "").length
  const room = Math.min(limit, budget - frame - NOTE_ROOM)
  if (room < 1) throw new Error("the result has no room for the page text")
  const part = full.slice(offset, offset + room)
  const next = offset + part.length
  const framed = untrusted(label, part)
  return {
    text:
      next < full.length
        ? `${framed}\n[${full.length - next} more characters: ${again(next)}]`
        : framed,
    shown: part.length,
    next,
  }
}
