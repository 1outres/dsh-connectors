import { isTimeZone } from "./time"

export interface TimeZoneSources {
  readonly argument?: string
  readonly poll?: string | null
  readonly setting?: string
}

export function resolveTimeZone(sources: TimeZoneSources): string {
  const value = [sources.argument, sources.poll, sources.setting].find(
    (candidate) => candidate !== undefined && candidate !== null && candidate.trim() !== "",
  )
  if (value === undefined || value === null) {
    throw new Error(
      "A time zone is needed. Pass the timeZone argument or set the connector's time zone.",
    )
  }
  const trimmed = value.trim()
  if (!isTimeZone(trimmed)) {
    throw new Error(`The time zone "${trimmed}" is not known. Use an IANA name like Asia/Tokyo.`)
  }
  return trimmed
}
