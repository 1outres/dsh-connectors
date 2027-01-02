import type { PicksSettingField, SettingPicks } from "../../src/contract"

export const roomsField: PicksSettingField = {
  key: "rooms",
  kind: "picks",
  label: { en: "Rooms" },
  agent: { note: "The owner picks the rooms.", change: "never" },
  levels: [
    { value: "some", label: { en: "Mentions" } },
    { value: "all", label: { en: "Everything" } },
  ],
  idPattern: "![^\\s,]+",
  maxPicks: 3,
  texts: {
    all: { en: "Every room" },
    picked: { en: "Picked rooms only" },
    add: { en: "Add rooms" },
    search: { en: "Search rooms" },
    none: { en: "No room is picked." },
    missing: { en: "The account is not in this room." },
  },
  default: { mode: "all", level: "some", picks: [] },
}

export const picked = (...ids: readonly string[]): SettingPicks => ({
  mode: "picked",
  level: "some",
  picks: ids.map((id) => ({ id, level: "some" })),
})
