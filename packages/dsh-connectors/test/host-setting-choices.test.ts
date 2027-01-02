import { describe, expect, it } from "vitest"
import type { SettingChoices } from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import { createEntriesHandlers } from "../src/host/remote/entries"
import { connectionInfo, fakeConnections } from "./support/connections"
import {
  addCatalogEntry,
  connector,
  emptyValues,
  hubFixture,
  target,
  targetKind,
} from "./support/hub"
import { roomsField } from "./support/picks"

const owner = { kind: "owner" }
const b1 = target("b1", "bot")
const choices = (id: string): SettingChoices => ({
  groups: [{ id: "g", label: { en: "Work" } }],
  choices: [{ id, name: "Team", groups: ["g"] }],
})

async function setup(load: (connectionId: string) => Promise<SettingChoices>) {
  const connections = fakeConnections({
    infos: [connectionInfo("c1", "ann@acme.test"), connectionInfo("c2", "bo@acme.test")],
  })
  const fixture = hubFixture({ connections: connections.gateway })
  const { hub } = fixture
  hub.registerSource(catalogSource)
  hub.registerTargetKind(targetKind({ id: "bot", targets: [b1] }))
  hub.registerConnector(
    connector("chat", {
      accounts: { kind: "oauth", provider: "acme", scopes: ["chat.read"] },
      settings: [roomsField],
      settingChoices: { rooms: { load: ({ connection }) => load(connection.info.id) } },
    }),
  )
  const entry = await addCatalogEntry(
    { hub } as never,
    "chat",
    { kind: "global" },
    {
      base: emptyValues({ accounts: ["c1", "c2"] }),
    },
  )
  const handlers = createEntriesHandlers({
    hub,
    insight: fixture.runtime.insight,
    choices: fixture.runtime.choices,
  })
  return { fixture, connections, hub, entry, handlers }
}

const everyBot = { kind: "global", targetKind: "bot" }

describe("the choices of a picks setting", () => {
  it("loads them from every account of the entry and releases the connections", async () => {
    const s = await setup(async (id) => choices(`!${id}`))
    const view = await s.handlers.settingChoices(owner, everyBot, s.entry.id, "rooms")
    expect(view).toEqual({
      accounts: [
        { connectionId: "c1", label: "ann@acme.test", ok: true, choices: choices("!c1") },
        { connectionId: "c2", label: "bo@acme.test", ok: true, choices: choices("!c2") },
      ],
    })
    expect(s.connections.releases.slice().sort()).toEqual(["c1", "c2"])
    await s.fixture.close()
  })

  it("uses the accounts of the target, and tells which account failed", async () => {
    const s = await setup(async (id) => {
      if (id === "c2") throw new Error("the server is busy")
      return choices("!a")
    })
    const both = await s.handlers.settingChoices(owner, everyBot, s.entry.id, "rooms")
    expect(both.accounts.map((account) => account.ok)).toEqual([true, false])
    expect(both.accounts[1]).toMatchObject({ problem: { en: "the server is busy" } })
    await s.hub.entries.setOverride(b1, s.entry.id, { accounts: ["c1"] })
    const one = await s.handlers.settingChoices(
      owner,
      { kind: "target", target: { kind: "bot", id: "b1" } },
      s.entry.id,
      "rooms",
    )
    expect(one.accounts.map((account) => account.connectionId)).toEqual(["c1"])
    await s.fixture.close()
  })

  it("refuses other callers and settings without choices", async () => {
    const s = await setup(async () => choices("!a"))
    await expect(
      s.handlers.settingChoices({ kind: "guest" }, everyBot, s.entry.id, "rooms"),
    ).rejects.toThrow(/only the owner/)
    await expect(s.handlers.settingChoices(owner, everyBot, s.entry.id, "mode")).rejects.toThrow(
      /no choices/,
    )
    await s.fixture.close()
  })
})
