import { type PollScheduleFields, pollWindows } from "./poll"
import { formatLocal, instantOfLocal, isDateString, isHalfHourTime } from "./time"

export interface Interval {
  readonly start: number
  readonly end: number
}

export interface SlotArgument {
  readonly date: string
  readonly start_time: string
  readonly end_time: string
}

export interface PollRange extends PollScheduleFields {
  readonly id: string
}

export function mergeIntervals(intervals: readonly Interval[]): readonly Interval[] {
  const sorted = [...intervals].sort(
    (left, right) => left.start - right.start || left.end - right.end,
  )
  const merged: Interval[] = []
  for (const interval of sorted) {
    if (!(interval.end > interval.start)) continue
    const last = merged.at(-1)
    if (last !== undefined && interval.start <= last.end) {
      merged[merged.length - 1] = {
        start: last.start,
        end: Math.max(last.end, interval.end),
      }
    } else {
      merged.push({ start: interval.start, end: interval.end })
    }
  }
  return merged
}

export function intervalsOfResponse(
  availabilities: readonly { readonly start: string; readonly end: string }[],
): readonly Interval[] {
  return mergeIntervals(
    availabilities.map((item) => ({ start: Date.parse(item.start), end: Date.parse(item.end) })),
  )
}

export function intervalsOfSlots(
  slots: readonly SlotArgument[],
  timeZone: string,
  poll: PollScheduleFields,
): readonly Interval[] {
  if (slots.length === 0) throw new Error("give at least one time slot")
  const windows = pollWindows(poll, poll.timeZone ?? timeZone)
  const intervals: Interval[] = []
  for (const slot of slots) {
    if (!isDateString(slot.date)) {
      throw new Error(`"${slot.date}" is not a date like 2026-01-31`)
    }
    if (!isHalfHourTime(slot.start_time) || !isHalfHourTime(slot.end_time)) {
      throw new Error("slot times must be HH:MM in steps of 30 minutes")
    }
    const start = instantOfLocal(slot.date, slot.start_time, timeZone)
    const end = instantOfLocal(slot.date, slot.end_time, timeZone)
    if (!(end > start)) throw new Error("each slot must end after it starts")
    if (!windows.some((window) => start >= window.start && end <= window.end)) {
      throw new Error(
        `the slot ${slot.date} ${slot.start_time}–${slot.end_time} is outside the poll's dates or time window`,
      )
    }
    intervals.push({ start, end })
  }
  return mergeIntervals(intervals)
}

export function intervalOfSchedule(
  date: string,
  startTime: string,
  endTime: string,
  timeZone: string,
  poll: PollScheduleFields,
  limitMins: number,
): Interval {
  if (!isDateString(date)) throw new Error(`"${date}" is not a date like 2026-01-31`)
  if (!isHalfHourTime(startTime) || !isHalfHourTime(endTime)) {
    throw new Error("schedule times must be HH:MM in steps of 30 minutes")
  }
  const start = instantOfLocal(date, startTime, timeZone)
  const end = instantOfLocal(date, endTime, timeZone)
  if (!(end > start)) throw new Error("the scheduled time must end after it starts")
  const windows = pollWindows(poll, poll.timeZone ?? timeZone)
  if (!windows.some((window) => start >= window.start && end <= window.end)) {
    throw new Error("the scheduled time is outside the poll's dates or time window")
  }
  if (limitMins > 0 && end - start > limitMins * 60_000) {
    throw new Error(`the scheduled time is longer than the poll's limit of ${limitMins} minutes`)
  }
  return { start, end }
}

export function describeInterval(interval: Interval, timeZone: string): string {
  return formatLocal(interval.start, timeZone)
}
