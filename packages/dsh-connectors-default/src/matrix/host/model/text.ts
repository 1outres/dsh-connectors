import { oneLine } from "../../../mail/library"

export function snippetOf(text: string, max: number): string {
  const line = oneLine(text)
  if (line.length <= max) return line
  if (max <= 1) return "…".slice(0, Math.max(0, max))
  return `${line.slice(0, max - 1)}…`
}

export function showTime(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return "?"
  return new Date(value).toISOString()
}
