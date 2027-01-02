import { describe, expect, it } from "vitest"
import type { ConnectorSettingValues } from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import {
  addCatalogEntry,
  connector,
  emptyValues,
  hubFixture,
  target,
  targetKind,
} from "./support/hub"
import { picked, roomsField } from "./support/picks"

const b1 = target("b1", "bot")
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

const oldConnector = () =>
  connector("chat", {
    settings: [
      {
        key: "rooms",
        kind: "text",
        label: { en: "Rooms" },
        agent: { note: "x", change: "never" },
        maxLength: 100,
        default: "",
      },
    ],
  })

const upgradeSettings = (
  settings: ConnectorSettingValues,
  base?: ConnectorSettingValues,
): ConnectorSettingValues => {
  if (typeof settings.rooms !== "string") return settings
  const ids = settings.rooms === "" ? [] : settings.rooms.split(",")
  if (base !== undefined) ids.push(`!base-${String(base.rooms)}`)
  return { ...settings, rooms: picked(...ids) }
}

describe("upgrading stored settings", () => {
  it("writes the new form of the base and every override once, with the old base in hand", async () => {
    const warnings: string[] = []
    const fixture = hubFixture({ warn: (message) => warnings.push(message) })
    const { hub } = fixture
    hub.registerSource(catalogSource)
    hub.registerTargetKind(targetKind({ id: "bot", targets: [b1] }))
    const unregister = hub.registerConnector(oldConnector())
    const entry = await addCatalogEntry(
      { hub } as never,
      "chat",
      { kind: "global" },
      {
        base: emptyValues({ settings: { rooms: "!a" } }),
      },
    )
    await hub.entries.setOverride(b1, entry.id, { enabled: true, settings: { rooms: "!b" } })
    unregister()
    let changes = 0
    hub.entries.subscribe(() => {
      changes += 1
    })
    hub.registerConnector(connector("chat", { settings: [roomsField], upgradeSettings }))
    await settle()
    expect(hub.entries.get(entry.id)?.base.settings).toEqual({ rooms: picked("!a") })
    expect(hub.entries.override(b1, entry.id)).toEqual({
      enabled: true,
      settings: { rooms: picked("!b", "!base-!a") },
    })
    expect(changes).toBe(2)
    expect(warnings).toEqual([])
    await fixture.close()
  })

  it("keeps the stored settings and warns when the upgrade gives invalid values", async () => {
    const warnings: string[] = []
    const fixture = hubFixture({ warn: (message) => warnings.push(message) })
    const { hub } = fixture
    hub.registerSource(catalogSource)
    hub.registerTargetKind(targetKind({ id: "bot", targets: [b1] }))
    const unregister = hub.registerConnector(oldConnector())
    const entry = await addCatalogEntry(
      { hub } as never,
      "chat",
      { kind: "global" },
      {
        base: emptyValues({ settings: { rooms: "bad" } }),
      },
    )
    unregister()
    hub.registerConnector(connector("chat", { settings: [roomsField], upgradeSettings }))
    await settle()
    expect(hub.entries.get(entry.id)?.base.settings).toEqual({ rooms: "bad" })
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain("chat")
    await fixture.close()
  })
})
