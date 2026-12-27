import { instantOfLocal, type PollClockTime, parsePollTime } from "./time"

export interface PollWindow {
  readonly date: string
  readonly start: number
  readonly end: number
}

export interface PollScheduleFields {
  readonly pollDates: readonly string[]
  readonly pollStartTime: string
  readonly pollEndTime: string
  readonly timeZone: string | null
}

export interface PollResponseLike {
  readonly id: string
  readonly user:
    | { readonly __typename: "User"; readonly id: string; readonly name: string }
    | { readonly __typename: "AnonymousUser"; readonly name: string }
  readonly availabilities: readonly { readonly start: string; readonly end: string }[]
}

export const GROUP = 0
export const ONE_ON_ONE = 1

export const POLL_TYPES = [GROUP, ONE_ON_ONE] as const

export function pollTypeName(type: number): string {
  switch (type) {
    case GROUP:
      return "group"
    case ONE_ON_ONE:
      return "one-on-one"
    default:
      return `type ${type}`
  }
}

export function pollWindows(poll: PollScheduleFields, timeZone: string): readonly PollWindow[] {
  const start = parsePollTime(poll.pollStartTime)
  const end = parsePollTime(poll.pollEndTime)
  const startTime = localWallTime(start)
  const endTime = localWallTime(end)
  const windows: PollWindow[] = []
  for (const date of poll.pollDates) {
    const windowStart = instantOfLocal(date, startTime, timeZone)
    const windowEnd = instantOfLocal(date, endTime, timeZone)
    if (windowEnd > windowStart) windows.push({ date, start: windowStart, end: windowEnd })
  }
  return windows
}

function localWallTime(time: PollClockTime): string {
  return `${String(time.hour).padStart(2, "0")}:${String(time.minute).padStart(2, "0")}`
}

export function pollWindowTimeZone(poll: PollScheduleFields, fallback: string): string {
  return poll.timeZone ?? fallback
}

export function responseName(response: PollResponseLike): string {
  return response.user.name
}

export function responseIsOwn(response: PollResponseLike, me: string): boolean {
  return response.user.__typename === "User" && response.user.id === me
}

export function maxDurationMins(value: number | null | undefined): number {
  return value !== null && value !== undefined && Number.isSafeInteger(value) && value > 0
    ? value
    : 0
}

export function defaultDurationMins(value: number | null | undefined): number {
  const limit = maxDurationMins(value)
  return limit >= 30 && limit % 30 === 0 ? limit : 30
}

export function durationMins(
  value: number | undefined,
  pollLimit: number | null | undefined,
): number {
  if (value === undefined) return defaultDurationMins(pollLimit)
  if (!Number.isSafeInteger(value) || value < 30 || value > 1440 || value % 30 !== 0) {
    throw new Error("duration_mins must be 30 to 1440 in steps of 30")
  }
  return value
}
