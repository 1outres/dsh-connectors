import type { ConnectorEventSource } from "@loutres/dsh-connectors/contract"
import { json } from "../../mail/library"
import type { LettuceMeetAccess } from "./access"
import {
  CURSOR_RESET_MESSAGE,
  eventsFrom,
  POLL_SCHEDULED,
  RESPONSE_ADDED,
  RESPONSE_CHANGED,
  RESPONSE_REMOVED,
  readEventCursor,
} from "./model/events"

export const LETTUCE_MEET_EVENT_INTERVAL_MS = 300_000

export const LETTUCE_MEET_EVENT_KINDS: ConnectorEventSource<LettuceMeetAccess>["kinds"] = [
  {
    kind: RESPONSE_ADDED,
    label: {
      en: "New answer to a LettuceMeet poll",
      ja: "LettuceMeet の poll への新しい回答",
    },
  },
  {
    kind: RESPONSE_CHANGED,
    label: {
      en: "Answer to a LettuceMeet poll changed",
      ja: "LettuceMeet の poll への回答の変更",
    },
  },
  {
    kind: RESPONSE_REMOVED,
    label: {
      en: "Answer to a LettuceMeet poll removed",
      ja: "LettuceMeet の poll への回答の削除",
    },
  },
  {
    kind: POLL_SCHEDULED,
    label: {
      en: "LettuceMeet poll time set or cleared",
      ja: "LettuceMeet の poll の確定時刻の設定・取り消し",
    },
  },
]

export function lettucemeetEvents(): ConnectorEventSource<LettuceMeetAccess> {
  return {
    kinds: LETTUCE_MEET_EVENT_KINDS,
    urgency: "batched",
    intervalMs: LETTUCE_MEET_EVENT_INTERVAL_MS,
    async poll(source, cursor) {
      const watched = await source.connection.access.client.watch(source.signal)
      const read = readEventCursor(cursor)
      const result = eventsFrom({
        cursor: read.ok ? read.value : undefined,
        polls: watched,
        me: source.connection.access.me,
      })
      return {
        events: result.events,
        cursor: json(result.cursor),
        ...(read.ok ? {} : { gap: CURSOR_RESET_MESSAGE }),
      }
    },
  }
}
