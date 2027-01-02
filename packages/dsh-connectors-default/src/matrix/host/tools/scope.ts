import { accessOf, type MatrixAccess, type MatrixRun } from "../access"
import { directRoomsOf, parseDirect } from "../model/direct"
import { coversInvite, coversNewRooms, coversRoom, roomScopeOf } from "../model/scope"

function outsideText(room: string): string {
  return `The Matrix room ${room} is outside the rooms this connector may use. The owner picks them in the connector's settings.`
}

async function directRoomIdsOf(
  access: MatrixAccess,
  signal: AbortSignal,
): Promise<readonly string[]> {
  const content = await access.client.accountData(access.me, "m.direct", signal)
  return directRoomsOf(parseDirect(content) ?? {})
}

export async function requireRoomInScope(run: MatrixRun, roomId: string): Promise<void> {
  const scope = roomScopeOf(run.settings)
  if (coversRoom(scope, roomId, false)) return
  if (coversRoom(scope, roomId, true)) {
    const direct = await directRoomIdsOf(accessOf(run), run.signal)
    if (direct.includes(roomId)) return
  }
  throw new Error(outsideText(roomId))
}

export function requireInviteInScope(run: MatrixRun, roomIdOrAlias: string): void {
  if (!coversInvite(roomScopeOf(run.settings), roomIdOrAlias)) {
    throw new Error(outsideText(roomIdOrAlias))
  }
}

export function requireNewRoomsInScope(run: MatrixRun): void {
  if (!coversNewRooms(roomScopeOf(run.settings))) {
    throw new Error(
      "This connector may not make new rooms. The owner limits its rooms in the connector's settings.",
    )
  }
}

export function outOfScopeNotes(run: MatrixRun, roomId: string, direct: boolean): string[] {
  return coversRoom(roomScopeOf(run.settings), roomId, direct) ? [] : [outsideText(roomId)]
}

export async function searchedRoomsOf(run: MatrixRun): Promise<readonly string[] | undefined> {
  const scope = roomScopeOf(run.settings)
  if (scope.kind === "all") return undefined
  const direct = scope.direct ? await directRoomIdsOf(accessOf(run), run.signal) : []
  const rooms = [...new Set([...scope.rooms.keys(), ...direct])]
  if (rooms.length === 0) {
    throw new Error(
      "No Matrix room can be searched. The owner picks the rooms in the connector's settings.",
    )
  }
  return rooms
}
