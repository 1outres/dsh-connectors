import { describe, expect, it } from "vitest"
import type { PicksSettingField } from "../src/contract"
import { definitionProblem } from "../src/shared/definition"
import { checkSetting, settingsProblem } from "../src/shared/settings"
import { connector } from "./support/hub"
import { picked, roomsField } from "./support/picks"

const over = (change: Partial<PicksSettingField>): PicksSettingField => ({
  ...roomsField,
  ...change,
})

describe("the value of a picks setting", () => {
  it("takes picks with a level and keeps their names", () => {
    const value = {
      mode: "picked" as const,
      level: "some",
      picks: [{ id: "!a", level: "all", name: " Team " }],
    }
    expect(checkSetting(roomsField, value)).toEqual({
      ok: true,
      value: { mode: "picked", level: "some", picks: [{ id: "!a", level: "all", name: "Team" }] },
    })
    expect(checkSetting(roomsField, { mode: "picked", level: "some", picks: [] }).ok).toBe(true)
  })

  it("refuses text, unknown modes and levels, wrong ids, repeated ids and too many picks", () => {
    const issue = (value: unknown) => {
      const checked = checkSetting(roomsField, value)
      return checked.ok ? undefined : checked.issue
    }
    expect(issue("!a")).toEqual({ kind: "type" })
    expect(issue({ ...picked("!a"), mode: "none" })).toEqual({ kind: "type" })
    expect(issue({ ...picked("!a"), extra: 1 })).toEqual({ kind: "type" })
    expect(issue({ ...picked("!a"), level: "loud" })).toEqual({ kind: "choice" })
    expect(issue({ ...picked(), picks: [{ id: "!a", level: "loud" }] })).toEqual({ kind: "choice" })
    expect(issue(picked("a"))).toEqual({ kind: "format" })
    expect(issue(picked("!a", "!a"))).toEqual({ kind: "format" })
    expect(issue(picked("!a", "!b", "!c", "!d"))).toEqual({ kind: "count", max: 3 })
  })
})

describe("the declaration of a picks setting", () => {
  it("accepts a complete field and refuses a broken one", () => {
    expect(settingsProblem([roomsField])).toBeUndefined()
    expect(settingsProblem([over({ levels: [] })])).toContain("levels")
    expect(settingsProblem([over({ idPattern: "(" })])).toContain("idPattern")
    expect(settingsProblem([over({ maxPicks: 0 })])).toContain("maxPicks")
    expect(settingsProblem([over({ default: picked("a") })])).toContain("default")
    expect(settingsProblem([over({ agent: { note: "x", change: "free" } as never })])).toContain(
      "never",
    )
  })

  it("lets a field depend only on a picks setting of the same connector", () => {
    const toggle = {
      key: "direct",
      kind: "toggle" as const,
      label: { en: "Direct" },
      agent: { note: "x", change: "never" as const },
      default: false,
    }
    expect(settingsProblem([roomsField, { ...toggle, onlyWhenPicked: "rooms" }])).toBeUndefined()
    expect(settingsProblem([roomsField, { ...toggle, onlyWhenPicked: "other" }])).toContain(
      "onlyWhenPicked",
    )
  })

  it("accepts a choice source only for a picks setting", () => {
    const load = async () => ({ groups: [], choices: [] })
    expect(
      definitionProblem(
        connector("chat", {
          accounts: { kind: "oauth", provider: "acme", scopes: ["chat.read"] },
          settings: [roomsField],
          settingChoices: { rooms: { load } },
        }),
      ),
    ).toBeUndefined()
    expect(definitionProblem(connector("chat", { settingChoices: { rooms: { load } } }))).toContain(
      "settingChoices",
    )
  })
})
