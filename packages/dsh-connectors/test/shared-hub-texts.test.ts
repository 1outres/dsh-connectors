import { describe, expect, it } from "vitest"
import { blockText, entryRefusalText, switchRefusalText } from "../src/shared/hub-texts"

const labels = {
  kind: (id: string) => (id === "bot" ? { en: "bots", ja: "ボット" } : { en: id }),
  connector: (id: string) =>
    id === "desktop" ? { en: "Desktop", ja: "デスクトップ" } : { en: id },
  target: (target: { readonly kind: string; readonly id: string }) => `${target.kind} ${target.id}`,
}

describe("the texts of blocks and refusals", () => {
  it("say why an entry cannot be on, in English and Japanese", () => {
    expect(blockText({ kind: "target-kind", allowed: ["bot"] }, labels)).toEqual({
      en: "Works only in: bots.",
      ja: "ボットでだけ使えます。",
    })
    expect(blockText({ kind: "capabilities", missing: ["process"] }, labels)).toEqual({
      en: "Needs running programs, which this place does not allow.",
      ja: "プログラムを動かすことが要りますが、ここではできません。",
    })
    expect(blockText({ kind: "requirements-off", connectors: ["desktop"] }, labels)).toEqual({
      en: "Turn on Desktop first.",
      ja: "先にデスクトップをオンにしてください。",
    })
  })

  it("name the places that already hold a duplicate", () => {
    expect(
      entryRefusalText(
        { kind: "duplicate", connector: "desktop", targets: [{ kind: "bot", id: "b1" }] },
        labels,
      ),
    ).toEqual({
      en: "Desktop is already added where it would be seen: bot b1.",
      ja: "デスクトップは、見える範囲にもう足してあります（bot b1）。",
    })
  })

  it("join every block of a refused switch", () => {
    expect(
      switchRefusalText(
        {
          kind: "blocked",
          blocks: [
            { kind: "target-kind", allowed: ["bot"] },
            { kind: "requirements-off", connectors: ["desktop"] },
          ],
        },
        labels,
      ).en,
    ).toBe("Works only in: bots. Turn on Desktop first.")
  })
})
