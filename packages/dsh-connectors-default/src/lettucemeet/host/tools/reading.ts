import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { oneLine, untrusted } from "../../../mail/library"
import type { LettuceMeetAccess, LettuceMeetRun } from "../access"
import { accessOf } from "../access"
import type { ConciseEvent } from "../lettucemeet/client"
import { bestSlots } from "../model/best"
import { dateListText } from "../model/changes"
import { durationMins, pollTypeName, responseIsOwn, responseName } from "../model/poll"
import { pollRefOf, pollUrl } from "../model/ref"
import { intervalsOfResponse } from "../model/slots"
import { clockTimeOf, formatLocalRange, isTimeZone, parsePollTime } from "../model/time"
import {
  DOCUMENT_RESULT_CHARS,
  LIST_RESULT_CHARS,
  MAX_BEST_SLOTS,
  MAX_DESCRIPTION_CHARS,
  MAX_RESPONSE_RANGES,
  pageOf,
  pageParameters,
  requestTimeZone,
  timeZoneParameter,
  tool,
  UNTRUSTED,
} from "./kit"

interface GetPollArguments {
  readonly poll: string
  readonly limit?: number
  readonly offset?: number
  readonly duration_mins?: number
  readonly timeZone?: string
}

interface ListPollsArguments {
  readonly kind?: "created" | "responded" | "all"
  readonly limit?: number
  readonly offset?: number
}

function slotRangeText(
  ranges: readonly { readonly start: string; readonly end: string }[],
  timeZone: string,
): string {
  const shown = ranges
    .slice(0, MAX_RESPONSE_RANGES)
    .map((range) => formatLocalRange(Date.parse(range.start), Date.parse(range.end), timeZone))
  return ranges.length > MAX_RESPONSE_RANGES
    ? `${shown.join(", ")} ... (${ranges.length - MAX_RESPONSE_RANGES} more)`
    : shown.join(", ")
}

function scheduleLabel(event: {
  readonly isScheduled: boolean
  readonly start: string | null
  readonly end: string | null
  readonly timeZone: string | null
}): string {
  if (!event.isScheduled) return "not scheduled"
  if (event.start === null || event.end === null) return "scheduled"
  if (event.timeZone !== null && isTimeZone(event.timeZone)) {
    return `scheduled ${formatLocalRange(Date.parse(event.start), Date.parse(event.end), event.timeZone)}`
  }
  return `scheduled ${event.start}–${event.end}`
}

function pollLine(event: ConciseEvent, relations: readonly string[]): string {
  const times = `${clockTimeOf(parsePollTime(event.pollStartTime))}–${clockTimeOf(parsePollTime(event.pollEndTime))}`
  const zone = event.timeZone ?? "time zone unknown"
  return `- ${oneLine(event.title)} · ${pollTypeName(event.type)} · ${relations.join(" and ")} · ${dateListText(event.pollDates)} · ${times} (${zone}) · ${scheduleLabel(event)} · updated ${event.updatedAt} · ${pollUrl(event.id)}`
}

function combinePolls(
  created: readonly ConciseEvent[],
  responded: readonly ConciseEvent[],
  kind: "created" | "responded" | "all",
): readonly { readonly event: ConciseEvent; readonly relations: readonly string[] }[] {
  const createdById = new Map(created.map((event) => [event.id, event]))
  const respondedById = new Map(responded.map((event) => [event.id, event]))
  const ids =
    kind === "created"
      ? [...createdById.keys()]
      : kind === "responded"
        ? [...respondedById.keys()]
        : [...new Set([...createdById.keys(), ...respondedById.keys()])]
  return ids
    .flatMap((id) => {
      const event = createdById.get(id) ?? respondedById.get(id)
      if (event === undefined) return []
      const relations = [
        ...(createdById.has(id) ? ["created"] : []),
        ...(respondedById.has(id) ? ["responded"] : []),
      ]
      return [{ event, relations }]
    })
    .sort(
      (left, right) =>
        Date.parse(right.event.updatedAt) - Date.parse(left.event.updatedAt) ||
        left.event.id.localeCompare(right.event.id),
    )
}

export function readingTools(): ConnectorTool<LettuceMeetAccess, undefined>[] {
  return [
    tool({
      name: "get_poll",
      description: `Read one LettuceMeet poll by URL or id: its dates, time window, answers and the best time ranges. Answers are shown with names only. ${UNTRUSTED}`,
      parameters: {
        poll: { type: "string", required: true, description: "The poll URL or id." },
        duration_mins: {
          type: "integer",
          description:
            "Find ranges of this many minutes, in steps of 30; default is the poll's limit or 30.",
        },
        ...pageParameters,
        timeZone: timeZoneParameter,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args: GetPollArguments) => ({
        title: "Read this LettuceMeet poll?",
        fields: [{ label: "Poll", value: args.poll }],
      }),
      async execute(args: GetPollArguments, run: LettuceMeetRun) {
        const access = accessOf(run)
        const { id, url } = pollRefOf(args.poll)
        const poll = await access.client.poll(id, run.signal)
        if (poll === null) throw new Error("No LettuceMeet poll with this URL or id.")
        const page = pageOf(args)
        const shownTimeZone = requestTimeZone(args, poll, run)
        const windowTimeZone = poll.timeZone ?? shownTimeZone
        const duration = durationMins(args.duration_mins, poll.maxScheduledDurationMins)
        const responses = (poll.pollResponses ?? []).slice().sort((left, right) => {
          const byName = oneLine(responseName(left)).localeCompare(oneLine(responseName(right)))
          return byName !== 0 ? byName : left.id.localeCompare(right.id)
        })
        const pageResponses = responses.slice(page.offset, page.offset + page.limit)
        const me = access.me
        const best = bestSlots({
          poll,
          responses: responses.map((response) => ({
            id: response.id,
            name: oneLine(responseName(response)),
            intervals: intervalsOfResponse(response.availabilities),
          })),
          durationMins: duration,
          timeZone: windowTimeZone,
          max: MAX_BEST_SLOTS,
        })
        const description = poll.description ?? ""
        const descriptionText = description.slice(0, MAX_DESCRIPTION_CHARS)
        const descriptionTruncated = description.length > MAX_DESCRIPTION_CHARS
        const lines: string[] = [
          `Poll: ${oneLine(poll.title)}`,
          `URL: ${url}`,
          `Type: ${pollTypeName(poll.type)}`,
          `Time zone: ${poll.timeZone ?? `${shownTimeZone} (from the connector)`}`,
          `Dates: ${poll.pollDates.join(", ")}`,
          `Time window: ${clockTimeOf(parsePollTime(poll.pollStartTime))}–${clockTimeOf(parsePollTime(poll.pollEndTime))} (${windowTimeZone})`,
          `Scheduled: ${scheduleLabel(poll)}`,
          `Editable: ${poll.editable ? "yes" : "no"}`,
        ]
        if (shownTimeZone !== windowTimeZone) lines.push(`Times shown in: ${shownTimeZone}`)
        lines.push("")
        if (descriptionText !== "") {
          lines.push(untrusted("Poll description", descriptionText))
          lines.push("")
        }
        lines.push(totalLabel("Responses", responses.length, pageResponses.length, page.offset))
        if (pageResponses.length === 0) {
          lines.push(responses.length === 0 ? "No responses." : "No responses at this offset.")
        } else {
          for (const response of pageResponses) {
            const own = responseIsOwn(response, me) ? " (you)" : ""
            lines.push(
              `- ${oneLine(responseName(response))}${own} · ${slotRangeText(response.availabilities, shownTimeZone) || "no times"} · id ${response.id}`,
            )
          }
        }
        lines.push("")
        lines.push(`Best time ranges for ${duration} minutes, shown in ${shownTimeZone}:`)
        if (best.length === 0) {
          lines.push("No time range has an answer.")
        } else {
          for (const slot of best) {
            lines.push(
              `- ${formatLocalRange(slot.start, slot.end, shownTimeZone)} · ${slot.count} of ${responses.length}: ${slot.names.join(", ")}`,
            )
          }
        }
        const nextOffset =
          page.offset + page.limit < responses.length ? page.offset + page.limit : null
        return {
          text: lines.join("\n"),
          data: {
            poll: {
              id: poll.id,
              url,
              title: poll.title,
              description: { text: descriptionText, truncated: descriptionTruncated },
              type: poll.type,
              pollType: pollTypeName(poll.type),
              timeZone: poll.timeZone,
              shownTimeZone,
              pollStartTime: poll.pollStartTime,
              pollEndTime: poll.pollEndTime,
              pollDates: [...poll.pollDates],
              start: poll.start,
              end: poll.end,
              isScheduled: poll.isScheduled,
              editable: poll.editable,
            },
            responses: pageResponses.map((response) => ({
              id: response.id,
              respondent: {
                kind: response.user.__typename === "User" ? "user" : "anonymous",
                name: response.user.name,
                own: responseIsOwn(response, me),
              },
              availabilities: response.availabilities.map((availability) => ({
                start: availability.start,
                end: availability.end,
              })),
            })),
            pagination: {
              total: responses.length,
              offset: page.offset,
              limit: page.limit,
              next: nextOffset,
            },
            bestSlots: {
              durationMins: duration,
              timeZone: shownTimeZone,
              slots: best.map((slot) => ({
                start: new Date(slot.start).toISOString(),
                end: new Date(slot.end).toISOString(),
                count: slot.count,
                responseIds: [...slot.responseIds],
                names: [...slot.names],
              })),
            },
          },
        }
      },
    }),
    tool({
      name: "list_polls",
      description: `List the LettuceMeet polls this account created or answered. Newest change first. ${UNTRUSTED}`,
      parameters: {
        kind: {
          type: "string",
          enum: ["created", "responded", "all"],
          description: "created, responded, or all; default all.",
        },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args: ListPollsArguments) => ({
        title: "List LettuceMeet polls?",
        fields: [{ label: "Kind", value: args.kind ?? "all" }],
      }),
      async execute(args: ListPollsArguments, run: LettuceMeetRun) {
        const access = accessOf(run)
        const kind = args.kind ?? "all"
        if (kind !== "created" && kind !== "responded" && kind !== "all") {
          throw new Error("kind must be created, responded or all")
        }
        const page = pageOf(args)
        const found = await access.client.polls(run.signal)
        const combined = combinePolls(found.events, found.responded, kind)
        const shown = combined.slice(page.offset, page.offset + page.limit)
        const text =
          shown.length === 0
            ? combined.length === 0
              ? "No LettuceMeet polls."
              : "No polls at this offset."
            : shown.map((item) => pollLine(item.event, item.relations)).join("\n")
        const nextOffset =
          page.offset + page.limit < combined.length ? page.offset + page.limit : null
        return {
          text,
          data: {
            polls: shown.map((item) => ({
              id: item.event.id,
              url: pollUrl(item.event.id),
              title: item.event.title,
              type: item.event.type,
              pollType: pollTypeName(item.event.type),
              relations: [...item.relations],
              pollDates: [...item.event.pollDates],
              timeZone: item.event.timeZone,
              pollStartTime: item.event.pollStartTime,
              pollEndTime: item.event.pollEndTime,
              start: item.event.start,
              end: item.event.end,
              isScheduled: item.event.isScheduled,
              createdAt: item.event.createdAt,
              updatedAt: item.event.updatedAt,
              editable: item.event.editable,
            })),
            pagination: {
              total: combined.length,
              offset: page.offset,
              limit: page.limit,
              next: nextOffset,
            },
          },
        }
      },
    }),
  ]
}

function totalLabel(label: string, total: number, shown: number, offset: number): string {
  if (total === 0) return `${label}: none.`
  const from = offset + 1
  const to = offset + shown
  return `${label}: ${total} total; showing ${from}–${to}.`
}
