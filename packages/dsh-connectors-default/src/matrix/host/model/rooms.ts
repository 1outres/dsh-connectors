import type { SyncJoinedRoom } from "../matrix/answers"
import type { MatrixEvent } from "./event"
import { stringField } from "./fields"

export function stateEventsOf(room: SyncJoinedRoom): readonly MatrixEvent[] {
  return room.state?.events ?? []
}

export function roomNameOfState(events: readonly MatrixEvent[]): string | undefined {
  for (const event of events) {
    if (event.type !== "m.room.name") continue
    const name = stringField(event.content, "name")
    if (name !== undefined && name.trim() !== "") return name
  }
  return undefined
}

export function roomAliasesOfState(events: readonly MatrixEvent[]): {
  readonly canonical: string | undefined
  readonly alt: readonly string[]
} {
  for (const event of events) {
    if (event.type !== "m.room.canonical_alias") continue
    const canonical = stringField(event.content, "alias")
    const altValue = event.content.alt_aliases
    const alt =
      Array.isArray(altValue) && altValue.every((item) => typeof item === "string")
        ? (altValue as readonly string[])
        : []
    return { canonical, alt }
  }
  return { canonical: undefined, alt: [] }
}

export function roomHasEncryption(events: readonly MatrixEvent[]): boolean {
  return events.some((event) => event.type === "m.room.encryption")
}

export function isSpace(events: readonly MatrixEvent[]): boolean {
  return events.some(
    (event) => event.type === "m.room.create" && stringField(event.content, "type") === "m.space",
  )
}

export function spaceChildrenOf(events: readonly MatrixEvent[]): readonly string[] {
  return events.flatMap((event) => {
    const via = event.content.via
    return event.type === "m.space.child" &&
      event.state_key !== undefined &&
      Array.isArray(via) &&
      via.length > 0
      ? [event.state_key]
      : []
  })
}
