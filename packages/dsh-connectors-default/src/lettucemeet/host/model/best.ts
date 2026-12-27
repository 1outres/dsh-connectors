import { type PollScheduleFields, pollWindows } from "./poll"
import type { Interval } from "./slots"
import { mergeIntervals } from "./slots"

export interface BestResponse {
  readonly id: string
  readonly name: string
  readonly intervals: readonly Interval[]
}

export interface BestSlot {
  readonly start: number
  readonly end: number
  readonly count: number
  readonly responseIds: readonly string[]
  readonly names: readonly string[]
}

export interface BestSlotOptions {
  readonly poll: PollScheduleFields
  readonly responses: readonly BestResponse[]
  readonly durationMins: number
  readonly timeZone: string
  readonly max?: number
}

const STEP_MS = 30 * 60_000

export function bestSlots(options: BestSlotOptions): readonly BestSlot[] {
  const duration = options.durationMins * 60_000
  const windows = pollWindows(options.poll, options.timeZone)
  const responses = options.responses.map((response) => ({
    ...response,
    intervals: mergeIntervals(response.intervals),
  }))
  const groups: BestSlot[] = []
  for (const window of windows) {
    const candidates: {
      readonly start: number
      readonly end: number
      readonly ids: readonly string[]
      readonly names: readonly string[]
      readonly signature: string
    }[] = []
    for (let start = window.start; start + duration <= window.end; start += STEP_MS) {
      const end = start + duration
      const available = responses.filter((response) =>
        response.intervals.some((interval) => interval.start <= start && interval.end >= end),
      )
      if (available.length === 0) {
        candidates.push({ start, end, ids: [], names: [], signature: "" })
        continue
      }
      const ids = available.map((response) => response.id).sort()
      const names = available.map((response) => response.name)
      candidates.push({ start, end, ids, names, signature: ids.join("\u0000") })
    }
    let current:
      | {
          readonly ids: readonly string[]
          readonly names: readonly string[]
          readonly signature: string
          start: number
          end: number
        }
      | undefined
    const close = () => {
      if (current === undefined || current.signature === "") return
      groups.push({
        start: current.start,
        end: current.end,
        count: current.ids.length,
        responseIds: current.ids,
        names: current.names,
      })
    }
    for (const candidate of candidates) {
      if (current !== undefined && candidate.signature === current.signature) {
        current = { ...current, end: candidate.end }
        continue
      }
      close()
      current =
        candidate.signature === ""
          ? undefined
          : {
              ids: candidate.ids,
              names: candidate.names,
              signature: candidate.signature,
              start: candidate.start,
              end: candidate.end,
            }
    }
    close()
  }
  return groups
    .sort(
      (left, right) => right.count - left.count || left.start - right.start || left.end - right.end,
    )
    .slice(0, options.max ?? 5)
}
