import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import type { LettuceMeetAccess, LettuceMeetRun } from "../access"
import { accessOf } from "../access"
import type { PollUpdateInput } from "../lettucemeet/client"
import { durationText, type PollChange, pollChanges } from "../model/changes"
import { GROUP, maxDurationMins, ONE_ON_ONE, pollTypeName } from "../model/poll"
import { pollRefOf } from "../model/ref"
import { intervalOfSchedule } from "../model/slots"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  clockTimeOf,
  formatLocalRange,
  isDateString,
  isTimeZone,
  isWholeHourTime,
  parsePollTime,
  pollTimeOf,
} from "../model/time"
import { resolveTimeZone } from "../model/timezone"
import {
  createTimeZoneParameter,
  requestTimeZone,
  timeZoneSetting,
  tool,
  UNTRUSTED,
  WRITE_RESULT_CHARS,
} from "./kit"

interface CreatePollArguments {
  readonly title: string
  readonly description?: string
  readonly dates: readonly string[]
  readonly start_time?: string
  readonly end_time?: string
  readonly type?: "group" | "one_on_one"
  readonly max_duration_mins?: number
  readonly timeZone?: string
}

interface UpdatePollArguments {
  readonly poll: string
  readonly title?: string
  readonly description?: string
  readonly dates?: readonly string[]
  readonly start_time?: string
  readonly end_time?: string
  readonly max_duration_mins?: number
  readonly timeZone?: string
}

interface DeletePollArguments {
  readonly poll: string
}

interface SchedulePollArguments {
  readonly poll: string
  readonly clear?: boolean
  readonly date?: string
  readonly start_time?: string
  readonly end_time?: string
  readonly timeZone?: string
}

const CreatePollSnapshotSchema = z
  .object({
    title: z.string(),
    dates: z.array(z.string()),
    startTime: z.string(),
    endTime: z.string(),
    type: z.number().int(),
    maxDurationMins: z.number().int(),
    timeZone: z.string(),
  })
  .strip()

const UpdatePollSnapshotSchema = z
  .object({
    poll: z
      .object({
        id: z.string(),
        title: z.string(),
        url: z.string(),
        updatedAt: z.string(),
        editable: z.boolean(),
        ownerId: z.string().nullable(),
        responseCount: z.number().int(),
      })
      .strip(),
    changes: z.array(
      z
        .object({
          label: z.string(),
          now: z.string(),
          next: z.string(),
        })
        .strip(),
    ),
    timeZone: z.string().nullable(),
    removedDates: z.array(z.string()),
  })
  .strip()

const DeletePollSnapshotSchema = z
  .object({
    poll: z
      .object({
        id: z.string(),
        title: z.string(),
        url: z.string(),
        updatedAt: z.string(),
        editable: z.boolean(),
        ownerId: z.string().nullable(),
        responseCount: z.number().int(),
        isScheduled: z.boolean(),
      })
      .strip(),
  })
  .strip()

const SchedulePollSnapshotSchema = z
  .object({
    poll: z
      .object({
        id: z.string(),
        title: z.string(),
        url: z.string(),
        updatedAt: z.string(),
        editable: z.boolean(),
        ownerId: z.string().nullable(),
        start: z.string().nullable(),
        end: z.string().nullable(),
        isScheduled: z.boolean(),
        timeZone: z.string().nullable(),
      })
      .strip(),
    scheduled: z
      .object({
        start: z.iso.datetime({ offset: true }),
        end: z.iso.datetime({ offset: true }),
      })
      .strip()
      .nullable(),
    timeZone: z.string().nullable(),
  })
  .strip()

function normalizedDates(value: readonly string[]): readonly string[] {
  if (value.length === 0) throw new Error("give at least one date")
  if (value.length > 366) throw new Error("give at most 366 dates")
  for (const date of value) {
    if (!isDateString(date)) throw new Error(`"${date}" is not a date like 2026-01-31`)
  }
  return [...new Set(value)].sort()
}

function wholeHour(value: string, name: string): string {
  if (!isWholeHourTime(value)) throw new Error(`${name} must be an hour like 09:00`)
  return value
}

function hourOf(value: string): number {
  return Number(value.slice(0, 2))
}

function durationLimit(value: number | undefined): number {
  if (value === undefined) return 0
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 180 ||
    (value !== 0 && (value < 30 || value % 30 !== 0))
  ) {
    throw new Error("max_duration_mins must be 0 or 30 to 180 in steps of 30")
  }
  return value
}

function pollTypeOf(value: string | undefined): number {
  if (value === undefined || value === "group") return GROUP
  if (value === "one_on_one") return ONE_ON_ONE
  throw new Error("type must be group or one_on_one")
}

function createPlan(args: CreatePollArguments, run: LettuceMeetRun) {
  if (args.title.trim() === "") throw new Error("title must not be blank")
  const dates = normalizedDates(args.dates)
  const startTime = wholeHour(args.start_time ?? "09:00", "start_time")
  const endTime = wholeHour(args.end_time ?? "17:00", "end_time")
  if (startTime >= endTime) throw new Error("start_time must be before end_time")
  const type = pollTypeOf(args.type)
  const maxDurationMins = durationLimit(args.max_duration_mins)
  const timeZone = resolveTimeZone({
    ...(args.timeZone === undefined ? {} : { argument: args.timeZone }),
    setting: timeZoneSetting(run),
  })
  return { title: args.title, dates, startTime, endTime, type, maxDurationMins, timeZone }
}

function noFields(args: UpdatePollArguments): boolean {
  return (
    args.title === undefined &&
    args.description === undefined &&
    args.dates === undefined &&
    args.start_time === undefined &&
    args.end_time === undefined &&
    args.max_duration_mins === undefined &&
    args.timeZone === undefined
  )
}

async function updatePlan(args: UpdatePollArguments, run: LettuceMeetRun) {
  const access = accessOf(run)
  const { id, url } = pollRefOf(args.poll)
  const poll = await access.client.poll(id, run.signal)
  if (poll === null) throw new Error("No LettuceMeet poll with this URL or id.")
  if (!poll.editable || poll.user?.id !== access.me) {
    throw new Error("Only the poll's owner can change it.")
  }
  if (noFields(args)) throw new Error("give at least one field to change")
  if (args.title !== undefined && args.title.trim() === "") {
    throw new Error("title must not be blank")
  }
  const currentStart = clockTimeOf(parsePollTime(poll.pollStartTime))
  const currentEnd = clockTimeOf(parsePollTime(poll.pollEndTime))
  if (args.start_time !== undefined) wholeHour(args.start_time, "start_time")
  if (args.end_time !== undefined) wholeHour(args.end_time, "end_time")
  const nextStart = args.start_time ?? currentStart
  const nextEnd = args.end_time ?? currentEnd
  if (nextStart >= nextEnd) throw new Error("start_time must be before end_time")
  const dates = args.dates === undefined ? undefined : normalizedDates(args.dates)
  if (args.max_duration_mins !== undefined) durationLimit(args.max_duration_mins)
  const currentDates = [...poll.pollDates].sort()
  let timeZone: string | null = null
  if (args.timeZone !== undefined) {
    timeZone = resolveTimeZone({ argument: args.timeZone })
  } else if (
    poll.timeZone === null &&
    (args.dates !== undefined || args.start_time !== undefined || args.end_time !== undefined)
  ) {
    timeZone = resolveTimeZone({ setting: timeZoneSetting(run) })
  }
  const changes = pollChanges(
    {
      title: poll.title,
      description: poll.description,
      pollStartTime: currentStart,
      pollEndTime: currentEnd,
      pollDates: currentDates,
      maxScheduledDurationMins: poll.maxScheduledDurationMins ?? 0,
      timeZone: poll.timeZone,
    },
    {
      ...(args.title === undefined ? {} : { title: args.title }),
      ...(args.description === undefined ? {} : { description: args.description }),
      ...(dates === undefined ? {} : { dates }),
      ...(args.start_time === undefined ? {} : { startTime: args.start_time }),
      ...(args.end_time === undefined ? {} : { endTime: args.end_time }),
      ...(args.max_duration_mins === undefined ? {} : { maxDurationMins: args.max_duration_mins }),
      ...(timeZone === null ? {} : { timeZone }),
    },
  )
  if (changes.length === 0) throw new Error("There is nothing to change.")
  const removedDates =
    dates === undefined ? [] : currentDates.filter((date) => !dates.includes(date))
  return {
    poll,
    snapshot: {
      poll: {
        id,
        title: poll.title,
        url,
        updatedAt: poll.updatedAt,
        editable: poll.editable,
        ownerId: poll.user?.id ?? null,
        responseCount: (poll.pollResponses ?? []).length,
      },
      changes: changes.map((change) => ({ ...change })),
      timeZone,
      removedDates,
    },
  }
}

async function deletePlan(args: DeletePollArguments, run: LettuceMeetRun) {
  const access = accessOf(run)
  const { id, url } = pollRefOf(args.poll)
  const poll = await access.client.poll(id, run.signal)
  if (poll === null) throw new Error("No LettuceMeet poll with this URL or id.")
  if (!poll.editable || poll.user?.id !== access.me) {
    throw new Error("Only the poll's owner can delete it.")
  }
  return {
    poll: {
      id,
      title: poll.title,
      url,
      updatedAt: poll.updatedAt,
      editable: poll.editable,
      ownerId: poll.user?.id ?? null,
      responseCount: (poll.pollResponses ?? []).length,
      isScheduled: poll.isScheduled,
    },
  }
}

function scheduleNowText(
  poll: {
    readonly start: string | null
    readonly end: string | null
    readonly isScheduled: boolean
    readonly timeZone: string | null
  },
  fallbackTimeZone: string | null,
): string {
  if (!poll.isScheduled) return "not scheduled"
  if (poll.start === null || poll.end === null) return "scheduled"
  const timeZone = poll.timeZone ?? fallbackTimeZone
  if (timeZone !== null && isTimeZone(timeZone)) {
    return formatLocalRange(Date.parse(poll.start), Date.parse(poll.end), timeZone)
  }
  return `${poll.start}–${poll.end}`
}

async function schedulePlan(args: SchedulePollArguments, run: LettuceMeetRun) {
  const access = accessOf(run)
  const { id, url } = pollRefOf(args.poll)
  const poll = await access.client.poll(id, run.signal)
  if (poll === null) throw new Error("No LettuceMeet poll with this URL or id.")
  if (!poll.editable || poll.user?.id !== access.me) {
    throw new Error("Only the poll's owner can schedule it.")
  }
  const current = {
    id,
    title: poll.title,
    url,
    updatedAt: poll.updatedAt,
    editable: poll.editable,
    ownerId: poll.user?.id ?? null,
    start: poll.start,
    end: poll.end,
    isScheduled: poll.isScheduled,
    timeZone: poll.timeZone,
  }
  if (args.clear === true) {
    if (args.date !== undefined || args.start_time !== undefined || args.end_time !== undefined) {
      throw new Error("When clear is true, do not pass date, start_time or end_time.")
    }
    return { poll, snapshot: { poll: current, scheduled: null, timeZone: null } }
  }
  if (args.date === undefined || args.start_time === undefined || args.end_time === undefined) {
    throw new Error("Give date, start_time and end_time, or set clear to true.")
  }
  const timeZone = requestTimeZone(args, poll, run)
  const interval = intervalOfSchedule(
    args.date,
    args.start_time,
    args.end_time,
    timeZone,
    poll,
    maxDurationMins(poll.maxScheduledDurationMins),
  )
  return {
    poll,
    snapshot: {
      poll: current,
      scheduled: {
        start: new Date(interval.start).toISOString(),
        end: new Date(interval.end).toISOString(),
      },
      timeZone,
    },
  }
}

function pollChangeFields(changes: readonly PollChange[]) {
  return changes.map((change) => ({
    label: change.label,
    value: `${oneLine(change.now)} → ${oneLine(change.next)}`,
  }))
}

function changeUpdateInput(
  args: UpdatePollArguments,
  plan: { readonly poll: { readonly id: string }; readonly timeZone: string | null },
): PollUpdateInput {
  return {
    id: plan.poll.id,
    ...(args.title === undefined ? {} : { title: args.title }),
    ...(args.description === undefined ? {} : { description: args.description }),
    ...(args.dates === undefined ? {} : { pollDates: normalizedDates(args.dates) }),
    ...(args.start_time === undefined
      ? {}
      : { pollStartTime: pollTimeOf(hourOf(wholeHour(args.start_time, "start_time")), 0) }),
    ...(args.end_time === undefined
      ? {}
      : { pollEndTime: pollTimeOf(hourOf(wholeHour(args.end_time, "end_time")), 0) }),
    ...(args.max_duration_mins === undefined
      ? {}
      : { maxScheduledDurationMins: args.max_duration_mins }),
    ...(plan.timeZone === null ? {} : { timeZone: plan.timeZone }),
  }
}

export function pollTools(): ConnectorTool<LettuceMeetAccess, undefined>[] {
  return [
    tool({
      name: "create_poll",
      description: `Create a LettuceMeet poll with dates and a time window. Asks the owner first. ${UNTRUSTED}`,
      parameters: {
        title: { type: "string", required: true, description: "The poll's title." },
        description: { type: "string", description: "The poll's description." },
        dates: {
          type: "array",
          required: true,
          items: { type: "string" },
          description: "The dates to ask about, in YYYY-MM-DD.",
        },
        start_time: { type: "string", description: "The first hour, HH:00; default 09:00." },
        end_time: { type: "string", description: "The last hour, HH:00; default 17:00." },
        type: {
          type: "string",
          enum: ["group", "one_on_one"],
          description: "group or one_on_one; default group.",
        },
        max_duration_mins: {
          type: "integer",
          description: "The longest time to schedule: 0, or 30 to 180 in steps of 30; default 0.",
        },
        timeZone: createTimeZoneParameter,
      },
      permission: { default: "ask" },
      readOnly: false,
      maxResultChars: WRITE_RESULT_CHARS,
      snapshot: async (args: CreatePollArguments, run) => createPlan(args, run),
      preview: (args: CreatePollArguments, snapshot) => {
        const shown = snapshotOf(CreatePollSnapshotSchema, snapshot)
        return {
          title: "Create a LettuceMeet poll?",
          fields: [
            { label: "Title", value: oneLine(args.title) },
            { label: "Type", value: pollTypeName(shown.type) },
            { label: "Dates", value: oneLine(shown.dates.join(", ")) },
            { label: "Time", value: `${shown.startTime}–${shown.endTime}` },
            { label: "Duration limit", value: durationText(shown.maxDurationMins) },
            { label: "Time zone", value: shown.timeZone },
          ],
          ...(args.description === undefined || args.description === ""
            ? {}
            : { body: args.description }),
        }
      },
      async execute(args: CreatePollArguments, run: LettuceMeetRun) {
        const approved = approvedSnapshot(CreatePollSnapshotSchema, run)
        const plan = approved ?? createPlan(args, run)
        const event = await accessOf(run).client.createPoll(
          {
            title: plan.title,
            ...(args.description === undefined ? {} : { description: args.description }),
            pollType: plan.type,
            pollStartTime: pollTimeOf(hourOf(plan.startTime), 0),
            pollEndTime: pollTimeOf(hourOf(plan.endTime), 0),
            pollDates: plan.dates,
            maxScheduledDurationMins: plan.maxDurationMins,
            timeZone: plan.timeZone,
          },
          run.signal,
        )
        const url = `https://lettucemeet.com/l/${event.id}`
        return {
          text: `Created LettuceMeet poll "${oneLine(event.title)}": ${url}`,
          data: {
            poll: {
              id: event.id,
              url,
              title: event.title,
              timeZone: event.timeZone,
              pollStartTime: event.pollStartTime,
              pollEndTime: event.pollEndTime,
              pollDates: [...event.pollDates],
              maxScheduledDurationMins: event.maxScheduledDurationMins,
            },
          },
        }
      },
    }),
    tool({
      name: "update_poll",
      description: `Change a LettuceMeet poll this account owns. It asks the owner first and stops if the poll changed while it waited. ${UNTRUSTED}`,
      parameters: {
        poll: { type: "string", required: true, description: "The poll URL or id." },
        title: { type: "string", description: "A new title." },
        description: { type: "string", description: "New description text." },
        dates: {
          type: "array",
          items: { type: "string" },
          description: "The new dates, in YYYY-MM-DD.",
        },
        start_time: { type: "string", description: "A new first hour, HH:00." },
        end_time: { type: "string", description: "A new last hour, HH:00." },
        max_duration_mins: {
          type: "integer",
          description: "A new limit: 0, or 30 to 180 in steps of 30.",
        },
        timeZone: {
          type: "string",
          description:
            "A new IANA time zone for the poll, for example Asia/Tokyo. If omitted, the poll's time zone is kept.",
        },
      },
      permission: { default: "ask" },
      readOnly: false,
      exclusive: "poll-write",
      maxResultChars: WRITE_RESULT_CHARS,
      snapshot: async (args: UpdatePollArguments, run) => (await updatePlan(args, run)).snapshot,
      preview: (args: UpdatePollArguments, snapshot) => {
        const shown = snapshotOf(UpdatePollSnapshotSchema, snapshot)
        return {
          title: "Change this LettuceMeet poll?",
          fields: [
            { label: "Poll", value: `${oneLine(shown.poll.title)} · ${shown.poll.url}` },
            ...pollChangeFields(shown.changes),
            { label: "Answers", value: String(shown.poll.responseCount) },
            ...(shown.removedDates.length === 0
              ? []
              : [
                  {
                    label: "Note",
                    value: "Answers on removed dates will no longer be shown.",
                  },
                ]),
          ],
          ...(args.description === undefined
            ? {}
            : {
                body: args.description === "" ? "(description cleared)" : args.description,
              }),
        }
      },
      async recheck(_args: UpdatePollArguments, run: LettuceMeetRun) {
        const shown = shownSnapshot(UpdatePollSnapshotSchema, run)
        const access = accessOf(run)
        const poll = await access.client.poll(shown.poll.id, run.signal)
        if (poll === null) return { proceed: false, reason: "the poll no longer exists" }
        if (!poll.editable || poll.user?.id !== access.me) {
          return { proceed: false, reason: "only the poll's owner can change it" }
        }
        if (poll.updatedAt !== shown.poll.updatedAt) {
          return {
            proceed: false,
            reason: `the poll changed since it was shown for approval (updated ${shown.poll.updatedAt}, now ${poll.updatedAt}); read it again`,
          }
        }
        return { proceed: true }
      },
      async execute(args: UpdatePollArguments, run: LettuceMeetRun) {
        const approved = approvedSnapshot(UpdatePollSnapshotSchema, run)
        const plan = approved === undefined ? (await updatePlan(args, run)).snapshot : approved
        const event = await accessOf(run).client.updatePoll(
          changeUpdateInput(args, plan),
          run.signal,
        )
        const url = plan.poll.url
        return {
          text: `Changed LettuceMeet poll "${oneLine(event.title)}": ${url}`,
          data: {
            poll: {
              id: event.id,
              url,
              title: event.title,
              timeZone: event.timeZone,
              pollStartTime: event.pollStartTime,
              pollEndTime: event.pollEndTime,
              pollDates: [...event.pollDates],
              start: event.start,
              end: event.end,
              isScheduled: event.isScheduled,
              updatedAt: event.updatedAt,
            },
          },
        }
      },
    }),
    tool({
      name: "delete_poll",
      description: `Delete a LettuceMeet poll this account owns and all its answers. It asks the owner first and stops if answers or the poll changed while it waited. ${UNTRUSTED}`,
      parameters: {
        poll: { type: "string", required: true, description: "The poll URL or id." },
      },
      permission: { default: "ask" },
      readOnly: false,
      exclusive: "poll-write",
      maxResultChars: WRITE_RESULT_CHARS,
      snapshot: async (args: DeletePollArguments, run) => deletePlan(args, run),
      preview: (_args: DeletePollArguments, snapshot) => {
        const shown = snapshotOf(DeletePollSnapshotSchema, snapshot)
        return {
          title: "Delete this LettuceMeet poll?",
          fields: [
            { label: "Poll", value: oneLine(shown.poll.title) },
            { label: "Answers", value: String(shown.poll.responseCount) },
            { label: "Scheduled", value: shown.poll.isScheduled ? "yes" : "no" },
            { label: "Link", value: shown.poll.url },
          ],
          body: "This deletes the poll and all its answers. It cannot be undone.",
        }
      },
      async recheck(_args: DeletePollArguments, run: LettuceMeetRun) {
        const shown = shownSnapshot(DeletePollSnapshotSchema, run)
        const access = accessOf(run)
        const poll = await access.client.poll(shown.poll.id, run.signal)
        if (poll === null) return { proceed: false, reason: "the poll no longer exists" }
        if (!poll.editable || poll.user?.id !== access.me) {
          return { proceed: false, reason: "only the poll's owner can delete it" }
        }
        if (poll.updatedAt !== shown.poll.updatedAt) {
          return {
            proceed: false,
            reason: `the poll changed since it was shown for approval (updated ${shown.poll.updatedAt}, now ${poll.updatedAt}); read it again`,
          }
        }
        return { proceed: true }
      },
      async execute(args: DeletePollArguments, run: LettuceMeetRun) {
        const approved = approvedSnapshot(DeletePollSnapshotSchema, run)
        const plan = approved ?? (await deletePlan(args, run))
        const message = await accessOf(run).client.deletePoll(plan.poll.id, run.signal)
        return {
          text: `Deleted LettuceMeet poll "${oneLine(plan.poll.title)}": ${message}`,
          data: { poll: { id: plan.poll.id, url: plan.poll.url, title: plan.poll.title } },
        }
      },
    }),
    tool({
      name: "schedule_poll",
      description: `Set or clear the scheduled time of a LettuceMeet poll this account owns. It asks the owner first and stops if the poll changed while it waited. ${UNTRUSTED}`,
      parameters: {
        poll: { type: "string", required: true, description: "The poll URL or id." },
        clear: { type: "boolean", description: "true removes the scheduled time." },
        date: { type: "string", description: "The date of the meeting, in YYYY-MM-DD." },
        start_time: { type: "string", description: "The start, HH:MM, on a 30-minute step." },
        end_time: { type: "string", description: "The end, HH:MM, on a 30-minute step." },
        timeZone: {
          type: "string",
          description:
            "The IANA time zone for the date and times. If omitted, the poll's time zone is used; if the poll has none, the connector's time zone is used.",
        },
      },
      permission: { default: "ask" },
      readOnly: false,
      exclusive: "poll-write",
      maxResultChars: WRITE_RESULT_CHARS,
      snapshot: async (args: SchedulePollArguments, run) =>
        (await schedulePlan(args, run)).snapshot,
      preview: (_args: SchedulePollArguments, snapshot) => {
        const shown = snapshotOf(SchedulePollSnapshotSchema, snapshot)
        const now = scheduleNowText(shown.poll, shown.timeZone)
        if (shown.scheduled === null) {
          return {
            title: "Clear the scheduled time?",
            fields: [
              { label: "Poll", value: `${oneLine(shown.poll.title)} · ${shown.poll.url}` },
              { label: "Now", value: now },
            ],
            body: "This removes the scheduled time from the poll.",
          }
        }
        return {
          title: "Schedule this LettuceMeet poll?",
          fields: [
            { label: "Poll", value: `${oneLine(shown.poll.title)} · ${shown.poll.url}` },
            { label: "Now", value: now },
            {
              label: "New",
              value:
                shown.timeZone === null
                  ? `${shown.scheduled.start}–${shown.scheduled.end}`
                  : formatLocalRange(
                      Date.parse(shown.scheduled.start),
                      Date.parse(shown.scheduled.end),
                      shown.timeZone,
                    ),
            },
            ...(shown.timeZone === null ? [] : [{ label: "Time zone", value: shown.timeZone }]),
          ],
        }
      },
      async recheck(_args: SchedulePollArguments, run: LettuceMeetRun) {
        const shown = shownSnapshot(SchedulePollSnapshotSchema, run)
        const access = accessOf(run)
        const poll = await access.client.poll(shown.poll.id, run.signal)
        if (poll === null) return { proceed: false, reason: "the poll no longer exists" }
        if (!poll.editable || poll.user?.id !== access.me) {
          return { proceed: false, reason: "only the poll's owner can schedule it" }
        }
        if (poll.updatedAt !== shown.poll.updatedAt) {
          return {
            proceed: false,
            reason: `the poll changed since it was shown for approval (updated ${shown.poll.updatedAt}, now ${poll.updatedAt}); read it again`,
          }
        }
        return { proceed: true }
      },
      async execute(args: SchedulePollArguments, run: LettuceMeetRun) {
        const approved = approvedSnapshot(SchedulePollSnapshotSchema, run)
        const plan = approved ?? (await schedulePlan(args, run)).snapshot
        const event = await accessOf(run).client.schedulePoll(
          {
            id: plan.poll.id,
            start: plan.scheduled === null ? null : plan.scheduled.start,
            end: plan.scheduled === null ? null : plan.scheduled.end,
          },
          run.signal,
        )
        const url = plan.poll.url
        const when =
          plan.scheduled === null
            ? null
            : plan.timeZone === null
              ? `${plan.scheduled.start}–${plan.scheduled.end}`
              : formatLocalRange(
                  Date.parse(plan.scheduled.start),
                  Date.parse(plan.scheduled.end),
                  plan.timeZone,
                )
        return {
          text:
            when === null
              ? `Cleared the scheduled time from LettuceMeet poll "${oneLine(plan.poll.title)}": ${url}`
              : `Scheduled LettuceMeet poll "${oneLine(plan.poll.title)}" for ${when}: ${url}`,
          data: {
            poll: {
              id: event.id,
              url,
              title: event.title,
              start: event.start,
              end: event.end,
              isScheduled: event.isScheduled,
              timeZone: event.timeZone,
              updatedAt: event.updatedAt,
            },
          },
        }
      },
    }),
  ]
}
