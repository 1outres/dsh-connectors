import type { ProcessSpec } from "../contract"

export function processSpecText(spec: ProcessSpec): string {
  const env = Object.entries(spec.env ?? {}).sort(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  )
  return JSON.stringify([spec.argv, spec.cwd ?? "", env])
}
