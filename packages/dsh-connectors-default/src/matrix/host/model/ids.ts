const CONTROL = /[\p{Cc}\p{Cf}]/u

const plain = (value: string): boolean =>
  value !== "" && value.trim() === value && !/\s/.test(value) && !CONTROL.test(value)

const prefixed = (value: string, prefix: string): boolean =>
  plain(value) && value.startsWith(prefix) && value.includes(":")

export function isUserId(value: string): boolean {
  return prefixed(value, "@")
}

export function isRoomId(value: string): boolean {
  return plain(value) && value.startsWith("!") && value.length > 1
}

export function isRoomAlias(value: string): boolean {
  return prefixed(value, "#")
}

export function isEventId(value: string): boolean {
  return plain(value) && value.startsWith("$")
}

export function requireUserId(value: string): string {
  if (!isUserId(value)) throw new Error("user_id must be a user id like @ann:example.org")
  return value
}

export function requireRoomId(value: string): string {
  if (!isRoomId(value)) throw new Error("room_id must be a room id like !abc:example.org")
  return value
}

export function requireRoomIdOrAlias(value: string): string {
  if (!isRoomId(value) && !isRoomAlias(value)) {
    throw new Error("room_id_or_alias must be a room id or alias like !abc:example.org")
  }
  return value
}

export function requireEventId(value: string): string {
  if (!isEventId(value)) throw new Error("event_id must be an event id like $abc")
  return value
}

export function requireVia(value: string): string {
  if (!plain(value) || value.includes("/") || value.includes("?") || value.includes("#")) {
    throw new Error("via must be a server name")
  }
  return value
}

export const MAX_VIA_SERVERS = 10

export function requireViaList(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((server) => typeof server !== "string")) {
    throw new Error("via must be a list of server names")
  }
  if (value.length > MAX_VIA_SERVERS) {
    throw new Error(`via can name at most ${MAX_VIA_SERVERS} servers`)
  }
  return value.map((server) => requireVia(server))
}

export interface Mxc {
  readonly serverName: string
  readonly mediaId: string
}

export function parseMxc(value: string): Mxc {
  const match = /^mxc:\/\/([^/\s]+)\/(.+)$/.exec(value)
  const serverName = match?.[1]
  const mediaId = match?.[2]
  if (
    serverName === undefined ||
    mediaId === undefined ||
    CONTROL.test(value) ||
    value.trim() !== value ||
    /\s/.test(value)
  ) {
    throw new Error("mxc must be an mxc URI like mxc://example.org/abc")
  }
  return { serverName, mediaId }
}
