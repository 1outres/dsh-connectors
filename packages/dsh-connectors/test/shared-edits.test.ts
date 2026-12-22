import { describe, expect, it } from "vitest"
import type { ConnectorEntry, TargetOverride } from "../src/contract"
import { planEdit } from "../src/shared/edits"
import type { EntryEdit, PageSubject } from "../src/shared/hub-views"

const workspace = { kind: "workspace", id: "w1" }
const other = { kind: "workspace", id: "w2" }

const entry = (scope: ConnectorEntry["scope"]): ConnectorEntry => ({
  id: "e1",
  source: { id: "catalog", input: { connector: "gmail" } },
  scope,
  base: { accounts: ["conn-1"], settings: { signature: "Hi" }, permissions: { send: "ask" } },
  initially: scope.kind === "global" ? { workspace: false } : {},
  createdAt: 1,
})

const globalEntry = entry({ kind: "global" })
const localEntry = entry({ kind: "target", target: workspace })
const globalPage: PageSubject = { kind: "global", targetKind: "workspace" }
const targetPage: PageSubject = { kind: "target", target: workspace }

const plan = (
  subject: PageSubject,
  item: ConnectorEntry,
  edit: EntryEdit,
  override?: TargetOverride,
) => planEdit({ subject, entry: item, override, edit })

describe("an edit on the global page", () => {
  it("turns the switch into the initial state of the page's target kind", () => {
    expect(plan(globalPage, globalEntry, { kind: "switch", on: true })).toEqual({
      kind: "initially",
      initially: { workspace: true },
    })
    expect(plan(globalPage, globalEntry, { kind: "switch-reset" })).toEqual({
      kind: "initially",
      initially: {},
    })
  })

  it("writes accounts, settings and tool permissions into the entry's own values", () => {
    expect(plan(globalPage, globalEntry, { kind: "accounts", accounts: ["conn-2"] })).toEqual({
      kind: "base",
      base: { ...globalEntry.base, accounts: ["conn-2"] },
    })
    expect(
      plan(globalPage, globalEntry, { kind: "setting", key: "signature", value: "Bye" }),
    ).toEqual({ kind: "base", base: { ...globalEntry.base, settings: { signature: "Bye" } } })
    expect(plan(globalPage, globalEntry, { kind: "setting-reset", key: "signature" })).toEqual({
      kind: "base",
      base: { ...globalEntry.base, settings: {} },
    })
    expect(
      plan(globalPage, globalEntry, { kind: "permission", tool: "send", permission: "allow" }),
    ).toEqual({ kind: "base", base: { ...globalEntry.base, permissions: { send: "allow" } } })
    expect(plan(globalPage, globalEntry, { kind: "permission-reset", tool: "send" })).toEqual({
      kind: "base",
      base: { ...globalEntry.base, permissions: {} },
    })
  })

  it("refuses what only a target can hold", () => {
    for (const edit of [
      { kind: "accounts-reset" },
      { kind: "permission", tool: "send", account: "conn-1", permission: "allow" },
      { kind: "permission-reset", tool: "send", account: "conn-1" },
    ] satisfies EntryEdit[]) {
      expect(plan(globalPage, globalEntry, edit).kind).toBe("refused")
    }
  })

  it("refuses an entry that belongs to one target", () => {
    expect(plan(globalPage, localEntry, { kind: "switch", on: true }).kind).toBe("refused")
  })
})

describe("an edit of a global entry on a target page", () => {
  it("writes the switch as an override and clears it to use the global value", () => {
    expect(plan(targetPage, globalEntry, { kind: "switch", on: true })).toEqual({
      kind: "override",
      target: workspace,
      override: { enabled: true },
    })
    expect(
      plan(targetPage, globalEntry, { kind: "switch-reset" }, { enabled: true, accounts: ["c"] }),
    ).toEqual({ kind: "override", target: workspace, override: { accounts: ["c"] } })
    expect(plan(targetPage, globalEntry, { kind: "switch-reset" }, { enabled: true })).toEqual({
      kind: "override",
      target: workspace,
      override: undefined,
    })
  })

  it("overrides accounts, settings and permissions, per tool and per account", () => {
    expect(plan(targetPage, globalEntry, { kind: "accounts", accounts: ["conn-2"] })).toEqual({
      kind: "override",
      target: workspace,
      override: { accounts: ["conn-2"] },
    })
    expect(
      plan(targetPage, globalEntry, { kind: "setting", key: "signature", value: "Yo" }),
    ).toEqual({ kind: "override", target: workspace, override: { settings: { signature: "Yo" } } })
    expect(
      plan(
        targetPage,
        globalEntry,
        { kind: "permission", tool: "send", account: "conn-1", permission: "allow" },
        { permissions: { send: { permission: "disallow" } } },
      ),
    ).toEqual({
      kind: "override",
      target: workspace,
      override: {
        permissions: { send: { permission: "disallow", accounts: { "conn-1": "allow" } } },
      },
    })
  })

  it("prunes emptied parts of the override", () => {
    expect(
      plan(
        targetPage,
        globalEntry,
        { kind: "permission-reset", tool: "send", account: "conn-1" },
        { permissions: { send: { accounts: { "conn-1": "allow" } } }, settings: { signature: "" } },
      ),
    ).toEqual({ kind: "override", target: workspace, override: { settings: { signature: "" } } })
    expect(
      plan(
        targetPage,
        globalEntry,
        { kind: "setting-reset", key: "signature" },
        { settings: { signature: "" } },
      ),
    ).toEqual({ kind: "override", target: workspace, override: undefined })
    expect(
      plan(
        targetPage,
        globalEntry,
        { kind: "accounts-reset" },
        { accounts: ["c"], enabled: false },
      ),
    ).toEqual({ kind: "override", target: workspace, override: { enabled: false } })
  })
})

describe("an edit of an entry that belongs to the page's target", () => {
  it("keeps the switch on by default and stores only the off state", () => {
    expect(plan(targetPage, localEntry, { kind: "switch", on: false })).toEqual({
      kind: "override",
      target: workspace,
      override: { enabled: false },
    })
    expect(plan(targetPage, localEntry, { kind: "switch", on: true }, { enabled: false })).toEqual({
      kind: "override",
      target: workspace,
      override: undefined,
    })
  })

  it("writes values into the entry and account exceptions into the override", () => {
    expect(plan(targetPage, localEntry, { kind: "accounts", accounts: [] })).toEqual({
      kind: "base",
      base: { ...localEntry.base, accounts: [] },
    })
    expect(
      plan(targetPage, localEntry, {
        kind: "permission",
        tool: "send",
        account: "conn-1",
        permission: "allow",
      }),
    ).toEqual({
      kind: "override",
      target: workspace,
      override: { permissions: { send: { accounts: { "conn-1": "allow" } } } },
    })
  })

  it("refuses an entry the target cannot see", () => {
    const hidden = entry({ kind: "target", target: other })
    expect(plan(targetPage, hidden, { kind: "switch", on: true }).kind).toBe("refused")
  })
})
