import type { MatrixEvent } from "./event"
import { stringArrayField, stringField } from "./fields"

export interface MatrixInvite {
  readonly roomId: string
  readonly name: string | null
  readonly aliases: readonly string[]
  readonly inviter: string | null
  readonly isDirect: boolean
  readonly encrypted: boolean
}

export function parseInvite(
  roomId: string,
  events: readonly MatrixEvent[],
  me: string,
): MatrixInvite {
  let name: string | null = null
  let aliases: string[] = []
  let inviter: string | null = null
  let isDirect = false
  let encrypted = false
  for (const event of events) {
    if (event.type === "m.room.name") {
      name = stringField(event.content, "name") ?? null
    } else if (event.type === "m.room.canonical_alias") {
      const canonical = stringField(event.content, "alias")
      const alt = stringArrayField(event.content, "alt_aliases") ?? []
      aliases = [canonical, ...alt].filter((alias): alias is string => alias !== undefined)
    } else if (event.type === "m.room.encryption") {
      encrypted = true
    } else if (event.type === "m.room.member" && event.state_key === me) {
      inviter = event.sender
      isDirect = event.content.is_direct === true
    }
  }
  return { roomId, name, aliases, inviter, isDirect, encrypted }
}
