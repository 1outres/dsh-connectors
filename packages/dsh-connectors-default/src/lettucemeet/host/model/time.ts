const FORMATTERS = new Map<string, Intl.DateTimeFormat>()

const DAY_MS = 24 * 60 * 60 * 1000

export interface LocalParts {
  readonly year: number
  readonly month: number
  readonly day: number
  readonly hour: number
  readonly minute: number
  readonly second: number
  readonly millisecond: number
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0")
}

function formatterOf(timeZone: string): Intl.DateTimeFormat {
  const found = FORMATTERS.get(timeZone)
  if (found !== undefined) return found
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
  FORMATTERS.set(timeZone, formatter)
  return formatter
}

export function isTimeZone(value: string): boolean {
  if (value.trim() === "") return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value })
    return true
  } catch {
    return false
  }
}

export function isDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  )
}

export function isClockTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/u.exec(value)
  if (match === null) return false
  const hour = Number(match[1])
  const minute = Number(match[2])
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

export function isHalfHourTime(value: string): boolean {
  if (!isClockTime(value)) return false
  return Number(value.slice(3, 5)) % 30 === 0
}

export function isWholeHourTime(value: string): boolean {
  if (!isClockTime(value)) return false
  return value.slice(3, 5) === "00"
}

export function localPartsOf(instant: number, timeZone: string): LocalParts {
  const parts = formatterOf(timeZone).formatToParts(new Date(instant))
  const values: Record<string, number> = {}
  for (const part of parts) {
    if (part.type === "literal") continue
    values[part.type] = Number(part.value)
  }
  const milliseconds = ((instant % 1000) + 1000) % 1000
  return {
    year: values.year ?? 0,
    month: values.month ?? 0,
    day: values.day ?? 0,
    hour: values.hour ?? 0,
    minute: values.minute ?? 0,
    second: values.second ?? 0,
    millisecond: milliseconds,
  }
}

function localAsUtc(instant: number, timeZone: string): number {
  const parts = localPartsOf(instant, timeZone)
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) +
    parts.millisecond
  )
}

function offsetOf(instant: number, timeZone: string): number {
  return localAsUtc(instant, timeZone) - instant
}

export function instantOfLocal(date: string, time: string, timeZone: string): number {
  if (!isDateString(date)) throw new Error(`"${date}" is not a date like 2026-01-31`)
  if (!isClockTime(time)) throw new Error(`"${time}" is not a time like 09:30`)
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  const day = Number(date.slice(8, 10))
  const hour = Number(time.slice(0, 2))
  const minute = Number(time.slice(3, 5))
  const wall = Date.UTC(year, month - 1, day, hour, minute)
  const before = offsetOf(wall - DAY_MS, timeZone)
  const after = offsetOf(wall + DAY_MS, timeZone)
  const candidates: number[] = []
  for (const offset of new Set([before, after])) {
    const instant = wall - offset
    if (localAsUtc(instant, timeZone) === wall) candidates.push(instant)
  }
  if (candidates.length > 0) return Math.min(...candidates)
  return wall - before
}

export function formatLocalDate(instant: number, timeZone: string): string {
  const parts = localPartsOf(instant, timeZone)
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}`
}

export function formatLocalTime(instant: number, timeZone: string): string {
  const parts = localPartsOf(instant, timeZone)
  return `${pad(parts.hour)}:${pad(parts.minute)}`
}

export function formatLocal(instant: number, timeZone: string): string {
  return `${formatLocalDate(instant, timeZone)} ${formatLocalTime(instant, timeZone)}`
}

export function formatLocalRange(start: number, end: number, timeZone: string): string {
  const startDate = formatLocalDate(start, timeZone)
  const endDate = formatLocalDate(end, timeZone)
  const startTime = formatLocalTime(start, timeZone)
  const endTime = formatLocalTime(end, timeZone)
  return startDate === endDate
    ? `${startDate} ${startTime}–${endTime}`
    : `${startDate} ${startTime}–${endDate} ${endTime}`
}

export interface PollClockTime {
  readonly hour: number
  readonly minute: number
}

export function parsePollTime(value: string): PollClockTime {
  const match = /^(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?Z$/u.exec(value)
  if (match === null) throw new Error(`"${value}" is not a poll time`)
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) throw new Error(`"${value}" is not a poll time`)
  return { hour, minute }
}

export function clockTimeOf(time: PollClockTime): string {
  return `${pad(time.hour)}:${pad(time.minute)}`
}

export function pollTimeOf(hour: number, minute: number): string {
  return `${pad(hour)}:${pad(minute)}:00Z`
}

export function localWallTimeOf(time: PollClockTime): string {
  return `${pad(time.hour)}:${pad(time.minute)}`
}
