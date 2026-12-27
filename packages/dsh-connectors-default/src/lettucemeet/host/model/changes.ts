export interface PollChangeFacts {
  readonly title: string
  readonly description: string | null
  readonly pollStartTime: string
  readonly pollEndTime: string
  readonly pollDates: readonly string[]
  readonly maxScheduledDurationMins: number
  readonly timeZone: string | null
}

export interface PollChangeInput {
  readonly title?: string
  readonly description?: string
  readonly dates?: readonly string[]
  readonly startTime?: string
  readonly endTime?: string
  readonly maxDurationMins?: number
  readonly timeZone?: string
}

export interface PollChange {
  readonly label: string
  readonly now: string
  readonly next: string
}

export function dateListText(dates: readonly string[]): string {
  if (dates.length === 0) return "none"
  const first = dates[0]
  const last = dates.at(-1)
  if (first === undefined || last === undefined) return "none"
  return dates.length <= 3 ? dates.join(", ") : `${first} – ${last} (${dates.length} dates)`
}

export function durationText(minutes: number): string {
  return minutes <= 0 ? "none" : `${minutes} minutes`
}

export function pollChanges(facts: PollChangeFacts, input: PollChangeInput): readonly PollChange[] {
  const changes: PollChange[] = []
  const add = (label: string, now: string, next: string) => {
    if (now !== next) changes.push({ label, now, next })
  }
  if (input.title !== undefined) add("Title", facts.title, input.title)
  if (input.description !== undefined) {
    const before = facts.description ?? ""
    if (before !== input.description) {
      changes.push({
        label: "Description",
        now: before === "" ? "none" : "set",
        next: input.description === "" ? "cleared" : "replaced; the new text is below the fields",
      })
    }
  }
  if (input.dates !== undefined) {
    add("Dates", dateListText([...facts.pollDates].sort()), dateListText([...input.dates].sort()))
  }
  const start = input.startTime ?? facts.pollStartTime
  const end = input.endTime ?? facts.pollEndTime
  add("Time", `${facts.pollStartTime}–${facts.pollEndTime}`, `${start}–${end}`)
  if (input.maxDurationMins !== undefined) {
    add(
      "Duration limit",
      durationText(facts.maxScheduledDurationMins),
      durationText(input.maxDurationMins),
    )
  }
  if (input.timeZone !== undefined) {
    add("Time zone", facts.timeZone ?? "unknown", input.timeZone)
  }
  return changes
}
