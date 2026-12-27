export type DirectMap = Readonly<Record<string, readonly string[]>>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export function parseDirect(value: unknown): DirectMap | undefined {
  if (!isRecord(value)) return undefined
  const map: Record<string, string[]> = {}
  for (const [userId, rooms] of Object.entries(value)) {
    if (!Array.isArray(rooms) || rooms.some((room) => typeof room !== "string")) return undefined
    map[userId] = [...(rooms as readonly string[])]
  }
  return map
}

export function directRoomsOf(direct: DirectMap): readonly string[] {
  const rooms: string[] = []
  for (const list of Object.values(direct)) {
    for (const room of list) {
      if (!rooms.includes(room)) rooms.push(room)
    }
  }
  return rooms
}

export function withDirectRoom(direct: DirectMap, userId: string, roomId: string): DirectMap {
  const current = direct[userId] ?? []
  if (current.includes(roomId)) return direct
  return { ...direct, [userId]: [...current, roomId] }
}

export function withoutDirectRoom(direct: DirectMap, roomId: string): DirectMap {
  const next: Record<string, readonly string[]> = {}
  for (const [userId, rooms] of Object.entries(direct)) {
    const kept = rooms.filter((room) => room !== roomId)
    if (kept.length > 0) next[userId] = kept
  }
  return next
}
