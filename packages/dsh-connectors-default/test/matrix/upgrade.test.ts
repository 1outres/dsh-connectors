import type { ConnectorSettingValues } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { upgradeMatrixSettings } from "../../src/matrix/host/upgrade"

const picked = (level: string, ...ids: readonly string[]) => ({
  mode: "picked",
  level,
  picks: ids.map((id) => ({ id, level })),
})
const all = (level: string) => ({ mode: "all", level, picks: [] })

describe("upgrading the room list of older versions", () => {
  it("turns the list of ids into picks, and an empty list into every room", () => {
    expect(upgradeMatrixSettings({ rooms: "!a:x, !b:x\n!a:x", invites: true })).toEqual({
      rooms: picked("mentions", "!a:x", "!b:x"),
      invites: true,
    })
    expect(upgradeMatrixSettings({ rooms: "" })).toEqual({ rooms: all("mentions") })
  })

  it("turns the switch for every message into a level", () => {
    expect(upgradeMatrixSettings({ allMessages: true })).toEqual({ rooms: all("all") })
    expect(upgradeMatrixSettings({ rooms: "!a:x", allMessages: true })).toEqual({
      rooms: picked("all", "!a:x"),
    })
  })

  it("takes the other half of an override from the values for all", () => {
    const base = { rooms: "!a:x", allMessages: true }
    expect(upgradeMatrixSettings({ rooms: "!b:x" }, base)).toEqual({ rooms: picked("all", "!b:x") })
    expect(upgradeMatrixSettings({ allMessages: false }, base)).toEqual({
      rooms: picked("mentions", "!a:x"),
    })
  })

  it("does not widen the rooms when the values for all are already new", () => {
    const base = { rooms: picked("mentions", "!a:x") } as ConnectorSettingValues
    expect(upgradeMatrixSettings({ allMessages: true }, base)).toEqual({
      rooms: picked("all", "!a:x"),
    })
  })

  it("leaves new and unrelated settings as they are", () => {
    for (const value of [{}, { directRooms: true }, { rooms: picked("all", "!a:x") }]) {
      expect(upgradeMatrixSettings(value as ConnectorSettingValues)).toBe(value)
    }
  })
})
