import { describe, expect, it } from "vitest"
import type { ConnectorEntry, ConnectorScope, TargetRef } from "../src/contract"
import { duplicateTargets, isVisible, resolveSwitch, sameTarget } from "../src/shared/entries"

const entry = (
  id: string,
  scope: ConnectorScope,
  initially: Readonly<Record<string, boolean>> = {},
): ConnectorEntry => ({
  id,
  source: { id: "catalog", input: { connector: id } },
  scope,
  base: { accounts: [], settings: {}, permissions: {} },
  initially,
  createdAt: 1,
})

const bot: TargetRef = { kind: "bot", id: "b1" }
const otherBot: TargetRef = { kind: "bot", id: "b2" }

describe("sameTarget and isVisible", () => {
  it("compare target kinds and ids", () => {
    expect(sameTarget(bot, { kind: "bot", id: "b1" })).toBe(true)
    expect(sameTarget(bot, otherBot)).toBe(false)
    expect(sameTarget(bot, { kind: "workspace", id: "b1" })).toBe(false)
  })

  it("makes global entries visible everywhere and target entries only in their target", () => {
    expect(isVisible({ kind: "global" }, bot)).toBe(true)
    expect(isVisible({ kind: "target", target: bot }, bot)).toBe(true)
    expect(isVisible({ kind: "target", target: otherBot }, bot)).toBe(false)
  })
})

describe("resolveSwitch", () => {
  const global = entry("g", { kind: "global" }, { bot: true })
  const off = entry("o", { kind: "global" }, {})
  const local = entry("l", { kind: "target", target: bot })

  it("uses the override when it sets enabled", () => {
    expect(resolveSwitch(global, "bot", { enabled: false })).toEqual({
      on: false,
      overridden: true,
    })
    expect(resolveSwitch(off, "bot", { enabled: true })).toEqual({ on: true, overridden: true })
    expect(resolveSwitch(local, "bot", { enabled: false })).toEqual({
      on: false,
      overridden: true,
    })
  })

  it("uses initially for global entries and on for target entries", () => {
    expect(resolveSwitch(global, "bot", undefined)).toEqual({ on: true, overridden: false })
    expect(resolveSwitch(global, "workspace", undefined)).toEqual({ on: false, overridden: false })
    expect(resolveSwitch(off, "bot", undefined)).toEqual({ on: false, overridden: false })
    expect(resolveSwitch(local, "bot", undefined)).toEqual({ on: true, overridden: false })
  })

  it("ignores an override without enabled", () => {
    expect(resolveSwitch(off, "bot", { accounts: ["a"] })).toEqual({ on: false, overridden: false })
  })
})

describe("duplicateTargets", () => {
  const global = entry("g", { kind: "global" })
  const local = entry("l", { kind: "target", target: bot })
  const otherLocal = entry("ol", { kind: "target", target: otherBot })

  it("lets a different connector coexist", () => {
    expect(
      duplicateTargets(
        { kind: "global" },
        "other",
        [
          { entry: global, connector: "wiki" },
          { entry: local, connector: "wiki" },
        ],
        undefined,
      ),
    ).toBeUndefined()
  })

  it("refuses a global entry that clashes with a global entry", () => {
    expect(
      duplicateTargets(
        { kind: "global" },
        "wiki",
        [{ entry: global, connector: "wiki" }],
        undefined,
      ),
    ).toEqual([])
  })

  it("lists the target scopes a global entry clashes with", () => {
    expect(
      duplicateTargets(
        { kind: "global" },
        "wiki",
        [
          { entry: local, connector: "wiki" },
          { entry: otherLocal, connector: "wiki" },
        ],
        undefined,
      ),
    ).toEqual([bot, otherBot])
  })

  it("refuses a target entry that clashes with a global entry", () => {
    expect(
      duplicateTargets(
        { kind: "target", target: bot },
        "wiki",
        [{ entry: global, connector: "wiki" }],
        undefined,
      ),
    ).toEqual([bot])
  })

  it("refuses a target entry that clashes in the same target but not another", () => {
    expect(
      duplicateTargets(
        { kind: "target", target: otherBot },
        "wiki",
        [{ entry: local, connector: "wiki" }],
        undefined,
      ),
    ).toBeUndefined()
    expect(
      duplicateTargets(
        { kind: "target", target: bot },
        "wiki",
        [{ entry: local, connector: "wiki" }],
        undefined,
      ),
    ).toEqual([bot])
  })

  it("ignores the entry itself and entries without a connector", () => {
    expect(
      duplicateTargets(
        { kind: "global" },
        "wiki",
        [
          { entry: global, connector: "wiki" },
          { entry: otherLocal, connector: undefined },
        ],
        "g",
      ),
    ).toBeUndefined()
  })
})
