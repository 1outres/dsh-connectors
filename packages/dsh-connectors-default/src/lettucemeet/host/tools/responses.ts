import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import type { LettuceMeetAccess, LettuceMeetRun } from "../access"
import { accessOf } from "../access"
import { responseState } from "../model/events"
import { responseIsOwn } from "../model/poll"
import { pollRefOf, pollUrl } from "../model/ref"
import { intervalsOfSlots, type SlotArgument } from "../model/slots"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  requestTimeZone,
  slotParameter,
  timeZoneParameter,
  tool,
  UNTRUSTED,
  WRITE_RESULT_CHARS,
} from "./kit"

interface RespondArguments {
  readonly poll: string
  readonly slots: readonly SlotArgument[]
  readonly timeZone?: string
}

interface UpdateResponseArguments {
  readonly response_id: string
  readonly slots: readonly SlotArgument[]
  readonly timeZone?: string
}

interface DeleteResponseArguments {
  readonly response_id: string
}

const RespondPollSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    url: z.string(),
    pollDates: z.array(z.string()),
    pollStartTime: z.string(),
    pollEndTime: z.string(),
    timeZone: z.string().nullable(),
    updatedAt: z.string(),
  })
  .strip()

const RespondSnapshotSchema = z
  .object({
    poll: RespondPollSchema,
    timeZone: z.string(),
    responseCount: z.number().int(),
    self: z.string(),
  })
  .strip()

const ResponseStateSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    fingerprint: z.string(),
    count: z.number().int(),
  })
  .strip()

const UpdateResponseSnapshotSchema = z
  .object({
    response: ResponseStateSchema,
    poll: RespondPollSchema,
    timeZone: z.string(),
  })
  .strip()

const DeleteResponseSnapshotSchema = z
  .object({
    response: ResponseStateSchema,
    poll: z
      .object({
        id: z.string(),
        title: z.string(),
        url: z.string(),
      })
      .strip(),
  })
  .strip()

function slotsText(slots: readonly SlotArgument[]): string {
  return slots.map((slot) => `${slot.date} ${slot.start_time}–${slot.end_time}`).join("\n")
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return [...left].sort().join("\u0000") === [...right].sort().join("\u0000")
}

function samePollSchedule(
  poll: {
    readonly pollDates: readonly string[]
    readonly pollStartTime: string
    readonly pollEndTime: string
    readonly timeZone: string | null
  },
  shown: {
    readonly pollDates: readonly string[]
    readonly pollStartTime: string
    readonly pollEndTime: string
    readonly timeZone: string | null
  },
): boolean {
  return (
    sameStrings(poll.pollDates, shown.pollDates) &&
    poll.pollStartTime === shown.pollStartTime &&
    poll.pollEndTime === shown.pollEndTime &&
    poll.timeZone === shown.timeZone
  )
}

function responseLabel(user: {
  readonly __typename: "User" | "AnonymousUser"
  readonly name: string
}): string {
  return oneLine(user.name)
}

async function respondPlan(args: RespondArguments, run: LettuceMeetRun) {
  const access = accessOf(run)
  const { id, url } = pollRefOf(args.poll)
  const poll = await access.client.poll(id, run.signal)
  if (poll === null) throw new Error("No LettuceMeet poll with this URL or id.")
  const timeZone = requestTimeZone(args, poll, run)
  intervalsOfSlots(args.slots, timeZone, poll)
  const mine = (poll.pollResponses ?? []).find((response) => responseIsOwn(response, access.me))
  if (mine !== undefined) {
    throw new Error(
      `This account already answered this poll (response id ${mine.id}). Use lettucemeet_update_response.`,
    )
  }
  return {
    poll,
    snapshot: {
      poll: {
        id,
        title: poll.title,
        url,
        pollDates: [...poll.pollDates],
        pollStartTime: poll.pollStartTime,
        pollEndTime: poll.pollEndTime,
        timeZone: poll.timeZone,
        updatedAt: poll.updatedAt,
      },
      timeZone,
      responseCount: (poll.pollResponses ?? []).length,
      self: access.name,
    },
  }
}

async function updateResponsePlan(args: UpdateResponseArguments, run: LettuceMeetRun) {
  const access = accessOf(run)
  const response = await access.client.response(args.response_id, run.signal)
  if (response === null) throw new Error("No LettuceMeet answer with this response id.")
  if (response.user.__typename !== "User" || response.user.id !== access.me) {
    throw new Error("This connector can change only answers made by the connected account.")
  }
  const poll = response.event
  const timeZone = requestTimeZone(args, poll, run)
  intervalsOfSlots(args.slots, timeZone, poll)
  const current = responseState(
    { id: response.id, user: response.user, availabilities: response.availabilities },
    access.me,
  )
  return {
    response,
    snapshot: {
      response: {
        id: response.id,
        name: responseLabel(response.user),
        fingerprint: current.fp,
        count: current.n,
      },
      poll: {
        id: poll.id,
        title: poll.title,
        url: pollUrl(poll.id),
        pollDates: [...poll.pollDates],
        pollStartTime: poll.pollStartTime,
        pollEndTime: poll.pollEndTime,
        timeZone: poll.timeZone,
        updatedAt: poll.updatedAt,
      },
      timeZone,
    },
  }
}

async function deleteResponsePlan(args: DeleteResponseArguments, run: LettuceMeetRun) {
  const access = accessOf(run)
  const response = await access.client.response(args.response_id, run.signal)
  if (response === null) throw new Error("No LettuceMeet answer with this response id.")
  if (response.user.__typename !== "User" || response.user.id !== access.me) {
    throw new Error("This connector can delete only answers made by the connected account.")
  }
  const current = responseState(
    { id: response.id, user: response.user, availabilities: response.availabilities },
    access.me,
  )
  return {
    response,
    snapshot: {
      response: {
        id: response.id,
        name: responseLabel(response.user),
        fingerprint: current.fp,
        count: current.n,
      },
      poll: {
        id: response.event.id,
        title: response.event.title,
        url: pollUrl(response.event.id),
      },
    },
  }
}

export function responseTools(): ConnectorTool<LettuceMeetAccess, undefined>[] {
  return [
    tool({
      name: "respond",
      description: `Add this account's availability to a LettuceMeet poll. It asks the owner first. It cannot change an anonymous answer. ${UNTRUSTED}`,
      parameters: {
        poll: { type: "string", required: true, description: "The poll URL or id." },
        slots: slotParameter,
        timeZone: timeZoneParameter,
      },
      permission: { default: "ask" },
      readOnly: false,
      exclusive: "poll-write",
      maxResultChars: WRITE_RESULT_CHARS,
      snapshot: async (args: RespondArguments, run) => (await respondPlan(args, run)).snapshot,
      preview: (args: RespondArguments, snapshot) => {
        const shown = snapshotOf(RespondSnapshotSchema, snapshot)
        return {
          title: "Answer this LettuceMeet poll?",
          fields: [
            { label: "Poll", value: `${oneLine(shown.poll.title)} · ${shown.poll.url}` },
            { label: "As", value: oneLine(shown.self) },
            { label: "Other answers", value: String(shown.responseCount) },
            { label: "Time zone", value: shown.timeZone },
          ],
          body: slotsText(args.slots),
        }
      },
      async recheck(_args: RespondArguments, run: LettuceMeetRun) {
        const shown = shownSnapshot(RespondSnapshotSchema, run)
        const access = accessOf(run)
        const poll = await access.client.poll(shown.poll.id, run.signal)
        if (poll === null) return { proceed: false, reason: "the poll no longer exists" }
        if (!samePollSchedule(poll, shown.poll)) {
          return {
            proceed: false,
            reason:
              "the poll's dates or time window changed since it was shown for approval; read it again",
          }
        }
        if ((poll.pollResponses ?? []).some((response) => responseIsOwn(response, access.me))) {
          return {
            proceed: false,
            reason:
              "this account answered the poll since it was shown for approval; use lettucemeet_update_response",
          }
        }
        return { proceed: true }
      },
      async execute(args: RespondArguments, run: LettuceMeetRun) {
        const approved = approvedSnapshot(RespondSnapshotSchema, run)
        const plan = approved ?? (await respondPlan(args, run)).snapshot
        const access = accessOf(run)
        const intervals = intervalsOfSlots(args.slots, plan.timeZone, plan.poll)
        const response = await access.client.createResponse(
          {
            eventId: plan.poll.id,
            availabilities: intervals.map((interval) => ({
              start: new Date(interval.start).toISOString(),
              end: new Date(interval.end).toISOString(),
            })),
          },
          run.signal,
        )
        const state = responseState(
          { id: response.id, user: response.user, availabilities: response.availabilities },
          access.me,
        )
        return {
          text: `Answered LettuceMeet poll "${oneLine(plan.poll.title)}" as ${oneLine(plan.self)}: ${response.id} · ${plan.poll.url}`,
          data: {
            poll_id: plan.poll.id,
            poll_url: plan.poll.url,
            response: {
              id: response.id,
              respondent: {
                kind: response.user.__typename === "User" ? "user" : "anonymous",
                name: response.user.name,
                own: state.own,
              },
              availabilities: response.availabilities.map((availability) => ({
                start: availability.start,
                end: availability.end,
              })),
            },
          },
        }
      },
    }),
    tool({
      name: "update_response",
      description: `Change this account's availability on a LettuceMeet poll. It asks the owner first and stops if the answer or poll changed while it waited. ${UNTRUSTED}`,
      parameters: {
        response_id: { type: "string", required: true, description: "The answer's id." },
        slots: slotParameter,
        timeZone: timeZoneParameter,
      },
      permission: { default: "ask" },
      readOnly: false,
      exclusive: "poll-write",
      maxResultChars: WRITE_RESULT_CHARS,
      snapshot: async (args: UpdateResponseArguments, run) =>
        (await updateResponsePlan(args, run)).snapshot,
      preview: (args: UpdateResponseArguments, snapshot) => {
        const shown = snapshotOf(UpdateResponseSnapshotSchema, snapshot)
        const next = intervalsOfSlots(args.slots, shown.timeZone, shown.poll).length
        return {
          title: "Change your answer?",
          fields: [
            { label: "Poll", value: `${oneLine(shown.poll.title)} · ${shown.poll.url}` },
            { label: "As", value: shown.response.name },
            { label: "Current", value: `${shown.response.count} time ranges` },
            { label: "New", value: `${next} time ranges` },
            { label: "Time zone", value: shown.timeZone },
          ],
          body: slotsText(args.slots),
        }
      },
      async recheck(_args: UpdateResponseArguments, run: LettuceMeetRun) {
        const shown = shownSnapshot(UpdateResponseSnapshotSchema, run)
        const access = accessOf(run)
        const response = await access.client.response(shown.response.id, run.signal)
        if (response === null) return { proceed: false, reason: "the answer no longer exists" }
        if (response.user.__typename !== "User" || response.user.id !== access.me) {
          return {
            proceed: false,
            reason: "this connector can change only answers made by this account",
          }
        }
        const current = responseState(
          {
            id: response.id,
            user: response.user,
            availabilities: response.availabilities,
          },
          access.me,
        )
        if (current.fp !== shown.response.fingerprint) {
          return {
            proceed: false,
            reason: "the answer changed since it was shown for approval; read it again",
          }
        }
        if (!samePollSchedule(response.event, shown.poll)) {
          return {
            proceed: false,
            reason:
              "the poll's dates or time window changed since it was shown for approval; read it again",
          }
        }
        return { proceed: true }
      },
      async execute(args: UpdateResponseArguments, run: LettuceMeetRun) {
        const approved = approvedSnapshot(UpdateResponseSnapshotSchema, run)
        const plan = approved ?? (await updateResponsePlan(args, run)).snapshot
        const access = accessOf(run)
        const intervals = intervalsOfSlots(args.slots, plan.timeZone, plan.poll)
        const response = await access.client.updateResponse(
          {
            id: plan.response.id,
            availabilities: intervals.map((interval) => ({
              start: new Date(interval.start).toISOString(),
              end: new Date(interval.end).toISOString(),
            })),
          },
          run.signal,
        )
        const state = responseState(
          { id: response.id, user: response.user, availabilities: response.availabilities },
          access.me,
        )
        return {
          text: `Changed the answer on LettuceMeet poll "${oneLine(plan.poll.title)}" (${plan.poll.url}): ${response.id}`,
          data: {
            poll_id: plan.poll.id,
            poll_url: plan.poll.url,
            response: {
              id: response.id,
              respondent: {
                kind: response.user.__typename === "User" ? "user" : "anonymous",
                name: response.user.name,
                own: state.own,
              },
              availabilities: response.availabilities.map((availability) => ({
                start: availability.start,
                end: availability.end,
              })),
            },
          },
        }
      },
    }),
    tool({
      name: "delete_response",
      description: `Delete this account's answer from a LettuceMeet poll. It asks the owner first and stops if the answer changed while it waited. ${UNTRUSTED}`,
      parameters: {
        response_id: { type: "string", required: true, description: "The answer's id." },
      },
      permission: { default: "ask" },
      readOnly: false,
      exclusive: "poll-write",
      maxResultChars: WRITE_RESULT_CHARS,
      snapshot: async (args: DeleteResponseArguments, run) =>
        (await deleteResponsePlan(args, run)).snapshot,
      preview: (_args: DeleteResponseArguments, snapshot) => {
        const shown = snapshotOf(DeleteResponseSnapshotSchema, snapshot)
        return {
          title: "Delete your answer?",
          fields: [
            { label: "Poll", value: `${oneLine(shown.poll.title)} · ${shown.poll.url}` },
            { label: "As", value: shown.response.name },
            { label: "Times", value: `${shown.response.count} time ranges` },
          ],
          body: "This removes your answer from the poll. It cannot be undone.",
        }
      },
      async recheck(_args: DeleteResponseArguments, run: LettuceMeetRun) {
        const shown = shownSnapshot(DeleteResponseSnapshotSchema, run)
        const access = accessOf(run)
        const response = await access.client.response(shown.response.id, run.signal)
        if (response === null) return { proceed: false, reason: "the answer no longer exists" }
        if (response.user.__typename !== "User" || response.user.id !== access.me) {
          return {
            proceed: false,
            reason: "this connector can delete only answers made by this account",
          }
        }
        const current = responseState(
          {
            id: response.id,
            user: response.user,
            availabilities: response.availabilities,
          },
          access.me,
        )
        if (current.fp !== shown.response.fingerprint) {
          return {
            proceed: false,
            reason: "the answer changed since it was shown for approval; read it again",
          }
        }
        return { proceed: true }
      },
      async execute(args: DeleteResponseArguments, run: LettuceMeetRun) {
        const approved = approvedSnapshot(DeleteResponseSnapshotSchema, run)
        const plan = approved ?? (await deleteResponsePlan(args, run)).snapshot
        const access = accessOf(run)
        await access.client.deleteResponse(plan.response.id, run.signal)
        return {
          text: `Deleted the answer on LettuceMeet poll "${oneLine(plan.poll.title)}": ${plan.poll.url}`,
          data: {
            poll_id: plan.poll.id,
            poll_url: plan.poll.url,
            response_id: plan.response.id,
          },
        }
      },
    }),
  ]
}
