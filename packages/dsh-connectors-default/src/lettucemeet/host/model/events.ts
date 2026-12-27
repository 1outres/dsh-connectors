import type { ConnectorEvent, ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import { fingerprint } from "./fingerprint"
import { pollUrl } from "./ref"
import { type Interval, intervalsOfResponse } from "./slots"
import { formatLocalRange, isTimeZone } from "./time"

export const RESPONSE_ADDED = "lettucemeet.response.added"
export const RESPONSE_CHANGED = "lettucemeet.response.changed"
export const RESPONSE_REMOVED = "lettucemeet.response.removed"
export const POLL_SCHEDULED = "lettucemeet.poll.scheduled"

export const CURSOR_RESET_MESSAGE =
  "the saved cursor was from an older version; the current answers and times are the new starting point, and changes before now were not reported"

export interface EventRespondent {
  readonly __typename: "User" | "AnonymousUser"
  readonly id?: string
  readonly name: string
}

export interface EventResponse {
  readonly id: string
  readonly user: EventRespondent
  readonly availabilities: readonly { readonly start: string; readonly end: string }[]
}

export interface WatchPoll {
  readonly id: string
  readonly title: string
  readonly updatedAt: string
  readonly timeZone: string | null
  readonly start: string | null
  readonly end: string | null
  readonly isScheduled: boolean
  readonly pollResponses: readonly EventResponse[] | null
}

const CursorResponseSchema = z
  .object({
    fp: z.string(),
    own: z.boolean(),
    n: z.number().int().min(0),
    name: z.string(),
  })
  .strip()

const CursorPollSchema = z
  .object({
    rev: z.number().int().min(0),
    start: z.iso.datetime({ offset: true }).nullable(),
    end: z.iso.datetime({ offset: true }).nullable(),
    isScheduled: z.boolean(),
    responses: z.record(z.string(), CursorResponseSchema),
  })
  .strip()

export const EventCursorSchema = z
  .object({
    v: z.literal(1),
    polls: z.record(z.string(), CursorPollSchema),
  })
  .strip()

export type EventCursor = z.infer<typeof EventCursorSchema>

export type CursorRead =
  { readonly ok: true; readonly value: EventCursor | undefined } | { readonly ok: false }

export function readEventCursor(value: ConnectorJson | undefined): CursorRead {
  if (value === undefined) return { ok: true, value: undefined }
  const parsed = EventCursorSchema.safeParse(value)
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false }
}

function baseFingerprint(user: EventRespondent, intervals: readonly Interval[]): string {
  const identity = `${user.__typename}:${user.id ?? ""}:${user.name}`
  const ranges = intervals.map((interval) => `${interval.start}-${interval.end}`).join(",")
  return fingerprint(`${identity}|${ranges}`)
}

export function responseState(response: EventResponse, me: string) {
  const intervals = intervalsOfResponse(response.availabilities)
  return {
    fp: baseFingerprint(response.user, intervals),
    own: response.user.__typename === "User" && response.user.id === me,
    n: intervals.length,
    name: oneLine(response.user.name),
  }
}

function occurredAtOf(updatedAt: string): number {
  const parsed = Date.parse(updatedAt)
  return Number.isFinite(parsed) ? parsed : 0
}

function scheduleText(poll: WatchPoll, start: string, end: string): string {
  if (poll.timeZone !== null && isTimeZone(poll.timeZone)) {
    const from = Date.parse(start)
    const to = Date.parse(end)
    if (Number.isFinite(from) && Number.isFinite(to)) {
      return formatLocalRange(from, to, poll.timeZone)
    }
  }
  return `${start}–${end}`
}

export function eventsFrom(input: {
  readonly cursor: EventCursor | undefined
  readonly polls: readonly WatchPoll[]
  readonly me: string
}): { readonly events: readonly ConnectorEvent[]; readonly cursor: EventCursor } {
  const events: ConnectorEvent[] = []
  const polls: EventCursor["polls"] = {}
  const previousPolls = input.cursor?.polls ?? {}
  const sorted = [...input.polls].sort((left, right) => left.id.localeCompare(right.id))
  for (const poll of sorted) {
    const previous = previousPolls[poll.id]
    const url = pollUrl(poll.id)
    const title = oneLine(poll.title)
    const responses: EventCursor["polls"][string]["responses"] = {}
    for (const response of (poll.pollResponses ?? [])
      .slice()
      .sort((left, right) => left.id.localeCompare(right.id))) {
      responses[response.id] = responseState(response, input.me)
    }
    if (previous === undefined) {
      polls[poll.id] = {
        rev: 0,
        start: poll.start,
        end: poll.end,
        isScheduled: poll.isScheduled,
        responses,
      }
      continue
    }
    const scheduleChanged =
      previous.start !== poll.start ||
      previous.end !== poll.end ||
      previous.isScheduled !== poll.isScheduled
    const added: string[] = []
    const changed: string[] = []
    for (const [id, response] of Object.entries(responses)) {
      const old = previous.responses[id]
      if (old === undefined) added.push(id)
      else if (old.fp !== response.fp) changed.push(id)
    }
    const removed = Object.keys(previous.responses)
      .filter((id) => responses[id] === undefined)
      .sort()
    const anyResponse = added.length > 0 || changed.length > 0 || removed.length > 0
    const rev = scheduleChanged || anyResponse ? previous.rev + 1 : previous.rev
    const occurredAt = occurredAtOf(poll.updatedAt)
    if (scheduleChanged) {
      const cleared = poll.start === null || poll.end === null
      const wasCleared = previous.start === null || previous.end === null
      const words = cleared
        ? "cleared the scheduled time"
        : wasCleared
          ? `scheduled the poll for ${scheduleText(poll, poll.start ?? "", poll.end ?? "")}`
          : `changed the scheduled time to ${scheduleText(poll, poll.start ?? "", poll.end ?? "")}`
      events.push({
        key: `lettucemeet:${poll.id}:${rev}:schedule`,
        kind: POLL_SCHEDULED,
        occurredAt,
        summary: oneLine(`${title} · ${words} · ${url}`),
        ref: {
          poll_id: poll.id,
          poll_url: url,
          start: poll.start,
          end: poll.end,
        },
      })
    }
    for (const id of added) {
      const response = responses[id]
      if (response === undefined) continue
      events.push({
        key: `lettucemeet:${poll.id}:${rev}:response:${id}:added`,
        kind: RESPONSE_ADDED,
        occurredAt,
        summary: oneLine(
          `${title} · ${response.name} answered (${response.n} time ranges) · ${url}`,
        ),
        ref: { poll_id: poll.id, poll_url: url, response_id: id },
        ...(response.own ? { own: true } : {}),
      })
    }
    for (const id of changed) {
      const response = responses[id]
      const old = previous.responses[id]
      if (response === undefined || old === undefined) continue
      events.push({
        key: `lettucemeet:${poll.id}:${rev}:response:${id}:changed`,
        kind: RESPONSE_CHANGED,
        occurredAt,
        summary: oneLine(
          `${title} · ${response.name} changed the answer (${old.n} → ${response.n} time ranges) · ${url}`,
        ),
        ref: { poll_id: poll.id, poll_url: url, response_id: id },
        ...(response.own ? { own: true } : {}),
      })
    }
    for (const id of removed) {
      const old = previous.responses[id]
      if (old === undefined) continue
      events.push({
        key: `lettucemeet:${poll.id}:${rev}:response:${id}:removed`,
        kind: RESPONSE_REMOVED,
        occurredAt,
        summary: oneLine(`${title} · ${old.name} removed the answer · ${url}`),
        ref: { poll_id: poll.id, poll_url: url, response_id: id },
        ...(old.own ? { own: true } : {}),
      })
    }
    polls[poll.id] = {
      rev,
      start: poll.start,
      end: poll.end,
      isScheduled: poll.isScheduled,
      responses,
    }
  }
  return { events, cursor: { v: 1, polls } }
}
