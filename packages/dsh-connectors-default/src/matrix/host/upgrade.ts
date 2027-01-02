import type {
  ConnectorSettingValue,
  ConnectorSettingValues,
  SettingPicks,
} from "@loutres/dsh-connectors/contract"
import { EVERY_MESSAGE, MENTIONS, ROOMS_SETTING } from "./settings"

const EVERY_MESSAGE_SWITCH = "allMessages"

function roomIdsOf(text: string): readonly string[] {
  return [...new Set(text.split(/[\s,]+/).filter((room) => room !== ""))]
}

function picksOf(rooms: ConnectorSettingValue | undefined, level: string): SettingPicks {
  if (typeof rooms === "object") {
    return { ...rooms, level, picks: rooms.picks.map((pick) => ({ ...pick, level })) }
  }
  const ids = typeof rooms === "string" ? roomIdsOf(rooms) : []
  return {
    mode: ids.length === 0 ? "all" : "picked",
    level,
    picks: ids.map((id) => ({ id, level })),
  }
}

export function upgradeMatrixSettings(
  settings: ConnectorSettingValues,
  base?: ConnectorSettingValues,
): ConnectorSettingValues {
  const { [EVERY_MESSAGE_SWITCH]: every, [ROOMS_SETTING.key]: rooms, ...rest } = settings
  if (every === undefined && typeof rooms !== "string") return settings
  const everyMessage = every ?? base?.[EVERY_MESSAGE_SWITCH]
  const level = everyMessage === true ? EVERY_MESSAGE : MENTIONS
  return { ...rest, [ROOMS_SETTING.key]: picksOf(rooms ?? base?.[ROOMS_SETTING.key], level) }
}
