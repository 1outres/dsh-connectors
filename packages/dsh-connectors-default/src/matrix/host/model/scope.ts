import type { ConnectorSettingValues, SettingPicks } from "@loutres/dsh-connectors/contract"
import { DIRECT_SETTING, EVERY_MESSAGE, INVITES_SETTING, ROOMS_SETTING } from "../settings"

export type RoomScope =
  | { readonly kind: "all"; readonly everyMessage: boolean }
  | {
      readonly kind: "picked"
      readonly rooms: ReadonlyMap<string, { readonly everyMessage: boolean }>
      readonly direct: boolean
      readonly invites: boolean
    }

function toggleOf(settings: ConnectorSettingValues, key: string): boolean {
  const value = settings[key]
  if (typeof value !== "boolean") throw new Error(`the ${key} setting must be true or false`)
  return value
}

function picksOf(settings: ConnectorSettingValues): SettingPicks {
  const value = settings[ROOMS_SETTING.key]
  if (typeof value !== "object") {
    throw new Error(`the ${ROOMS_SETTING.key} setting must be a choice of rooms`)
  }
  return value
}

export function roomScopeOf(settings: ConnectorSettingValues): RoomScope {
  const { mode, level, picks } = picksOf(settings)
  const direct = toggleOf(settings, DIRECT_SETTING.key)
  const invites = toggleOf(settings, INVITES_SETTING.key)
  if (mode === "all") return { kind: "all", everyMessage: level === EVERY_MESSAGE }
  const rooms = new Map(
    picks.map((pick) => [pick.id, { everyMessage: pick.level === EVERY_MESSAGE }]),
  )
  return { kind: "picked", rooms, direct, invites }
}

export function sendsEveryMessage(scope: RoomScope, roomId: string): boolean {
  return scope.kind === "all" ? scope.everyMessage : scope.rooms.get(roomId)?.everyMessage === true
}

export function coversRoom(scope: RoomScope, roomId: string, direct: boolean): boolean {
  return scope.kind === "all" || scope.rooms.has(roomId) || (scope.direct && direct)
}

export function coversInvite(scope: RoomScope, roomId: string): boolean {
  return scope.kind === "all" || scope.rooms.has(roomId) || scope.invites
}

export function coversNewRooms(scope: RoomScope): boolean {
  return scope.kind === "all" || scope.invites
}
