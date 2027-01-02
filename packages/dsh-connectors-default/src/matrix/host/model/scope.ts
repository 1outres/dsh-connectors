import type { ConnectorSettingValues } from "@loutres/dsh-connectors/contract"
import { DIRECT_SETTING, INVITES_SETTING, MESSAGES_SETTING, ROOMS_SETTING } from "../settings"

export type RoomScope =
  | { readonly kind: "all" }
  | {
      readonly kind: "named"
      readonly rooms: readonly string[]
      readonly direct: boolean
      readonly invites: boolean
    }

function toggleOf(settings: ConnectorSettingValues, key: string): boolean {
  const value = settings[key]
  if (typeof value !== "boolean") throw new Error(`the ${key} setting must be true or false`)
  return value
}

function roomIdsOf(settings: ConnectorSettingValues): readonly string[] {
  const value = settings[ROOMS_SETTING.key]
  if (typeof value !== "string") throw new Error(`the ${ROOMS_SETTING.key} setting must be text`)
  return [...new Set(value.split(/[\s,]+/).filter((room) => room !== ""))]
}

export function roomScopeOf(settings: ConnectorSettingValues): RoomScope {
  const rooms = roomIdsOf(settings)
  const direct = toggleOf(settings, DIRECT_SETTING.key)
  const invites = toggleOf(settings, INVITES_SETTING.key)
  return rooms.length === 0 ? { kind: "all" } : { kind: "named", rooms, direct, invites }
}

export function sendsEveryMessage(settings: ConnectorSettingValues): boolean {
  return toggleOf(settings, MESSAGES_SETTING.key)
}

export function coversRoom(scope: RoomScope, roomId: string, direct: boolean): boolean {
  return scope.kind === "all" || scope.rooms.includes(roomId) || (scope.direct && direct)
}

export function coversInvite(scope: RoomScope, roomId: string): boolean {
  return scope.kind === "all" || scope.rooms.includes(roomId) || scope.invites
}

export function coversNewRooms(scope: RoomScope): boolean {
  return scope.kind === "all" || scope.invites
}
