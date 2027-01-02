import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FaceContext } from "../src/client/face"
import { createLatestSaver } from "../src/client/models/latest-saver"
import {
  choiceSections,
  MAX_CHOICES_SHOWN,
  pickRows,
  typedPick,
  withoutPicks,
  withPickLevel,
  withPicks,
} from "../src/client/models/picks"
import { settingShown } from "../src/client/models/settings"
import { PickedList, PicksPanel } from "../src/client/pages/PicksSetting"
import { SettingsGroup } from "../src/client/pages/SettingsGroup"
import type { SettingChoice } from "../src/contract"
import type { PageSubject, SettingChoicesAccount } from "../src/shared/hub-views"
import { fakeFace, gmail } from "./support/client"
import { picked, roomsField } from "./support/picks"

const choice = (id: string, name: string, over: Partial<SettingChoice> = {}): SettingChoice => ({
  id,
  name,
  groups: ["work"],
  ...over,
})

const account = (
  connectionId: string,
  choices: readonly SettingChoice[],
): SettingChoicesAccount => ({
  connectionId,
  label: connectionId,
  ok: true,
  choices: { groups: [{ id: "work", label: { en: "Work", ja: "仕事" } }], choices },
})

const team = choice("!team", "Team", { detail: { en: "3 members" }, keywords: ["#team:x"] })
const secret = choice("!secret", "Secret", { warning: { en: "Encrypted" } })
const alone = choice("!alone", "ＡＬＯＮＥ", { groups: [] })
const c1 = account("c1", [team, secret, alone])
const broken: SettingChoicesAccount = {
  connectionId: "c2",
  label: "c2",
  ok: false,
  problem: { en: "busy" },
}

describe("picked rows", () => {
  it("shows the loaded name and place, and says what the account does not have", () => {
    const value = withPicks(roomsField, picked(), [team, { id: "!gone", name: "Old name" }])
    expect(pickRows(value, [c1])).toEqual([
      {
        id: "!team",
        name: "Team",
        level: "some",
        place: { en: "Work", ja: "仕事" },
        detail: { en: "3 members" },
        missing: false,
      },
      { id: "!gone", name: "Old name", level: "some", missing: true },
    ])
  })

  it("does not call a pick missing while choices load or an account failed", () => {
    for (const accounts of [undefined, [], [c1, broken]]) {
      expect(pickRows(picked("!gone"), accounts)[0]?.missing).toBe(false)
    }
  })
})

describe("the choices to pick from", () => {
  const found = (query: string) =>
    choiceSections([c1], query).sections.flatMap((section) => section.choices.map((c) => c.id))

  it("groups them and finds them by name, other names and id", () => {
    expect(choiceSections([c1], "").sections.map((s) => [s.label?.en, s.choices.length])).toEqual([
      ["Work", 2],
      [undefined, 1],
    ])
    expect(found("TEAM")).toEqual(["!team"])
    expect(found("#team")).toEqual(["!team"])
    expect(found("!sec")).toEqual(["!secret"])
    expect(found("alone")).toEqual(["!alone"])
    expect(found("nothing")).toEqual([])
  })

  it("names the account only when there are several", () => {
    const { sections } = choiceSections([c1, account("c3", [choice("!b", "B")]), broken], "")
    expect(sections.map((section) => section.label?.ja ?? section.label?.en)).toEqual([
      "c1 › 仕事",
      "c1",
      "c3 › 仕事",
    ])
  })

  it("shows a limited number and counts the rest", () => {
    const many = Array.from({ length: MAX_CHOICES_SHOWN + 5 }, (_, n) => choice(`!${n}`, `R${n}`))
    const result = choiceSections([account("c1", many)], "")
    expect(result.sections[0]?.choices).toHaveLength(MAX_CHOICES_SHOWN)
    expect(result.hidden).toBe(5)
  })
})

describe("changing picks", () => {
  it("adds without repeats up to the limit, with the level new picks start from", () => {
    const value = { ...picked("!a"), level: "all" }
    const next = withPicks(
      roomsField,
      value,
      ["!a", "!b", "!c", "!d"].map((id) => ({ id })),
    )
    expect(next.picks).toEqual([
      { id: "!a", level: "some" },
      { id: "!b", level: "some" },
      { id: "!c", level: "some" },
    ])
    expect(withPickLevel(next, "!a", "all").picks[0]).toEqual({ id: "!a", level: "all" })
    expect(withoutPicks(next, ["!a", "!c"]).picks.map((pick) => pick.id)).toEqual(["!b"])
  })

  it("keeps the mode when the last pick goes away", () => {
    expect(withoutPicks(picked("!a"), ["!a"])).toEqual(picked())
  })

  it("offers a typed id only when it is one and is not listed or picked", () => {
    const typed = (query: string) => typedPick(roomsField, picked("!a"), [c1], query)
    expect(typed(" !new ")).toBe("!new")
    for (const query of ["new", "!a", "!team", ""]) expect(typed(query), query).toBeUndefined()
  })
})

describe("saving the latest value", () => {
  it("writes one at a time and skips values that were replaced while it waited", async () => {
    const written: number[] = []
    const release: (() => void)[] = []
    const finished: boolean[] = []
    const saver = createLatestSaver<number>({
      write: (value) => {
        written.push(value)
        return new Promise((resolve) => release.push(() => resolve(true)))
      },
      started: () => {},
      finished: (ok) => finished.push(ok),
    })
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
    for (const value of [1, 2, 3]) saver.save(value)
    expect(written).toEqual([1])
    release[0]?.()
    await settle()
    expect(written).toEqual([1, 3])
    release[1]?.()
    await settle()
    expect(finished).toEqual([true])
  })
})

describe("the picks on the page", () => {
  const { face } = fakeFace()
  const draw = (element: ReactElement) =>
    renderToStaticMarkup(createElement(FaceContext.Provider, { value: face }, element))
  const ready = { status: "ready" as const, accounts: [c1, broken] }

  it("lists what is picked with a level and a way to remove it", () => {
    const html = draw(
      createElement(PickedList, {
        field: roomsField,
        value: withPicks(roomsField, picked(), [team]),
        state: ready,
        onChange: () => {},
      }),
    )
    expect(html).toContain("1 picked")
    expect(html).toContain("Work · 3 members")
    expect(html).toContain('aria-label="Remove Team"')
    expect(html).toContain('aria-label="Messages to send from Team"')
  })

  it("says so when nothing is picked", () => {
    const html = draw(
      createElement(PickedList, {
        field: roomsField,
        value: picked(),
        state: ready,
        onChange: () => {},
      }),
    )
    expect(html).toContain("No room is picked.")
  })

  it("draws the choices with checks, warnings and the account that failed", () => {
    const html = draw(
      createElement(PicksPanel, {
        field: roomsField,
        value: picked("!team"),
        state: ready,
        onChange: () => {},
        onLoad: () => {},
        onClose: () => {},
      }),
    )
    expect(html.match(/type="checkbox"/g)).toHaveLength(3)
    expect(html.match(/checked=""/g)).toHaveLength(1)
    expect(html).toContain("Encrypted")
    expect(html).toContain("Could not load from c2: busy")
    expect(html).toContain("Load again")
  })

  it("adds the id to choices that share a name", () => {
    const twins = account("c1", [team, choice("!twin", "Team")])
    const html = draw(
      createElement(PicksPanel, {
        field: roomsField,
        value: picked(),
        state: { status: "ready", accounts: [twins] },
        onChange: () => {},
        onLoad: () => {},
        onClose: () => {},
      }),
    )
    expect(html).toContain(">!team<")
    expect(html).toContain(">!twin<")
  })

  it("offers to go back only where the picks replace the values for all", () => {
    const own = gmail({
      base: { accounts: [], settings: { rooms: picked("!a") }, permissions: {} },
      override: { settings: { rooms: picked("!a") } },
      values: { accounts: [], settings: { rooms: picked("!a") }, permissions: {} },
    })
    const group = (subject: PageSubject) =>
      draw(
        createElement(SettingsGroup, {
          subject,
          entry: own,
          fields: [roomsField],
          error: null,
          edit: async () => true,
        }),
      )
    expect(group({ kind: "target", target: { kind: "workspace", id: "w1" } })).toContain(
      "data-dshc-setting-reset",
    )
    expect(group({ kind: "global", targetKind: "bot" })).not.toContain("data-dshc-setting-reset")
  })

  it("does not say that nothing matches when no account could load", () => {
    const html = draw(
      createElement(PicksPanel, {
        field: roomsField,
        value: picked(),
        state: { status: "ready", accounts: [broken] },
        onChange: () => {},
        onLoad: () => {},
        onClose: () => {},
      }),
    )
    expect(html).toContain("Could not load from c2: busy")
    expect(html).not.toContain("Nothing matches.")
  })

  it("offers to add a typed id", () => {
    const html = draw(
      createElement(PicksPanel, {
        field: roomsField,
        value: picked(),
        state: ready,
        query: "!new",
        onChange: () => {},
        onLoad: () => {},
        onClose: () => {},
      }),
    )
    expect(html).toContain("Add this ID")
  })

  it("shows the settings that depend on picks only while picks are used", () => {
    const direct = {
      key: "direct",
      kind: "toggle" as const,
      label: { en: "Direct chats" },
      agent: { note: "x", change: "never" as const },
      default: false,
      onlyWhenPicked: "rooms",
    }
    expect(settingShown(direct, { rooms: picked() })).toBe(true)
    expect(settingShown(direct, { rooms: roomsField.default })).toBe(false)
    const group = (rooms: typeof roomsField.default) =>
      draw(
        createElement(SettingsGroup, {
          subject: { kind: "global", targetKind: "bot" },
          entry: gmail({
            values: { accounts: [], settings: { rooms, direct: false }, permissions: {} },
          }),
          fields: [roomsField, direct],
          error: null,
          edit: async () => true,
        }),
      )
    expect(group(roomsField.default)).not.toContain("Direct chats")
    expect(group(roomsField.default)).toContain("Messages to send")
    expect(group(picked("!a"))).toContain("Direct chats")
    expect(group(picked("!a"))).toContain("Add rooms")
  })
})
