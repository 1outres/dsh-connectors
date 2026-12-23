import { describe, expect, it } from "vitest"
import { newEntryRequest, startDraft } from "../src/client/models/add-flow"
import { askOf, startedCallOf } from "../src/client/models/approval"
import {
  entryGroups,
  entryName,
  rowMetaOf,
  rowStatusOf,
  switchLocked,
} from "../src/client/models/rows"
import { entrySections } from "../src/client/models/sections"
import { accountRows, accountsChanged, settingChanged, toolRows } from "../src/client/models/tools"
import type { ConnectionView } from "../src/contract"
import type { EntryView, HubPage, PageSubject } from "../src/shared/hub-views"

const w1 = { kind: "workspace", id: "w1" }
const targetPage: PageSubject = { kind: "target", target: w1 }
const globalPage: PageSubject = { kind: "global", targetKind: "workspace" }

const gmail = (over: Partial<EntryView> = {}): EntryView => ({
  id: "e1",
  source: "catalog",
  connector: "gmail",
  input: { connector: "gmail" },
  scope: { kind: "global" },
  createdAt: 1,
  state: {
    kind: "built",
    definition: {
      id: "gmail",
      name: { en: "Gmail" },
      description: { en: "Read and send mail." },
      icon: { kind: "builtin", name: "mail" },
      settings: [],
      accounts: { kind: "oauth", provider: "google", scopes: [] },
      tools: [
        {
          name: "send",
          toolName: "gmail_send",
          description: "Send a mail.",
          permission: "ask",
          readOnly: false,
        },
      ],
      capabilities: [],
    },
  },
  switch: { on: true, overridden: false },
  blocks: [],
  active: true,
  base: { accounts: ["conn-1"], settings: {}, permissions: {} },
  initially: { workspace: true },
  values: { accounts: ["conn-1"], settings: {}, permissions: { send: "ask" } },
  consents: [],
  ...over,
})

const connection = (id: string, label: string): ConnectionView => ({
  id,
  provider: "google",
  method: "oauth",
  services: ["gmail"],
  label,
  account: { subject: id, email: `${label.toLowerCase()}@example.com` },
  status: "active",
  createdAt: 1,
  authorizedAt: 1,
  grantedScopes: [],
})

describe("the status of a row", () => {
  it("is one short status: unfinished setup, a block, or a start that is not ready", () => {
    expect(
      rowStatusOf(
        gmail({
          blocks: [{ kind: "build-problem", problem: { en: "load the tools" }, unfinished: true }],
        }),
      ),
    ).toEqual({ kind: "unfinished" })
    expect(
      rowStatusOf(gmail({ blocks: [{ kind: "capabilities", missing: ["process"] }] })),
    ).toEqual({ kind: "blocked" })
    const failed = { state: "failed" as const, reason: "boom", at: 1 }
    expect(rowStatusOf(gmail({ readiness: failed }))).toEqual({
      kind: "readiness",
      readiness: failed,
    })
    expect(
      rowStatusOf(gmail({ readiness: failed, switch: { on: false, overridden: false } })),
    ).toEqual({ kind: "none" })
    expect(rowStatusOf(gmail({ readiness: { state: "ready", since: 1 } }))).toEqual({
      kind: "none",
    })
  })
})

describe("the meta line of a row", () => {
  it("stays calm and never repeats the status", () => {
    expect(
      rowMetaOf(
        gmail({
          blocks: [{ kind: "capabilities", missing: ["process"] }],
          readiness: { state: "unavailable", cause: "accounts", reason: "no account" },
        }),
        [],
      ),
    ).toEqual({ kind: "no-account" })
  })

  it("shows the source's summary, then the accounts, then the description", () => {
    expect(rowMetaOf(gmail({ summary: "https://mcp.example" }), [])).toEqual({
      kind: "summary",
      text: "https://mcp.example",
    })
    expect(rowMetaOf(gmail(), [connection("conn-1", "Work")])).toEqual({
      kind: "accounts",
      names: ["Work"],
    })
    expect(rowMetaOf(gmail(), [])).toEqual({ kind: "no-account" })
  })

  it("locks the switch only when the entry is off and cannot be turned on", () => {
    expect(switchLocked(gmail({ blocks: [{ kind: "target-kind", allowed: ["bot"] }] }))).toBe(false)
    expect(
      switchLocked(
        gmail({
          switch: { on: false, overridden: false },
          blocks: [{ kind: "target-kind", allowed: ["bot"] }],
        }),
      ),
    ).toBe(true)
  })
})

describe("the name of an entry", () => {
  it("uses the source title while the entry is not built", () => {
    expect(
      entryName(
        gmail({ state: { kind: "problem", problem: { en: "x" } }, title: { en: "Notes" } }),
      ),
    ).toEqual({ en: "Notes" })
    expect(entryName(gmail({ state: { kind: "problem", problem: { en: "x" } } }))).toEqual({
      en: "gmail",
    })
  })
})

describe("the groups of a page", () => {
  it("splits a target page into the global entries and its own", () => {
    const page: HubPage = {
      subject: targetPage,
      entries: [gmail(), gmail({ id: "e2", scope: { kind: "target", target: w1 } })],
      catalog: [],
    }
    expect(entryGroups(page).map((group) => [group.key, group.entries.length])).toEqual([
      ["global", 1],
      ["target", 1],
    ])
    expect(entryGroups({ ...page, entries: [] })).toEqual([])
    expect(entryGroups({ ...page, subject: globalPage, entries: [] })).toEqual([])
  })
})

describe("the tool rows", () => {
  it("mark a tool changed in the layer the page writes", () => {
    const entry = gmail({
      base: { accounts: ["conn-1"], settings: { signature: "x" }, permissions: { send: "allow" } },
      override: { permissions: { send: { accounts: { "conn-1": "disallow" } } } },
    })
    expect(toolRows(globalPage, entry).map((row) => row.changed)).toEqual([true])
    expect(toolRows(targetPage, entry).map((row) => row.changed)).toEqual([false])
    expect(settingChanged(globalPage, entry, "signature")).toBe(true)
    expect(settingChanged(targetPage, entry, "signature")).toBe(false)
    expect(accountsChanged(targetPage, gmail({ override: { accounts: [] } }))).toBe(true)
  })

  it("list account exceptions only on a target page", () => {
    const entry = gmail({
      override: { permissions: { send: { accounts: { "conn-1": "disallow" } } } },
    })
    const [row] = toolRows(targetPage, entry)
    if (row === undefined) throw new Error("no row")
    expect(accountRows(targetPage, entry, row, [connection("conn-1", "Work")])).toEqual([
      { connectionId: "conn-1", name: "Work", effective: "disallow", changed: true },
    ])
    expect(accountRows(globalPage, entry, row, [connection("conn-1", "Work")])).toEqual([])
  })
})

describe("the add flow", () => {
  const kinds = [
    { id: "workspace", name: { en: "Workspace" }, ownsScope: true },
    { id: "bot", name: { en: "Bot" }, ownsScope: true },
  ]

  it("starts on the page's own place, on for its target kind", () => {
    const draft = startDraft(targetPage, kinds, "catalog", { connector: "gmail" })
    expect(draft).toEqual({
      source: "catalog",
      input: { connector: "gmail" },
      scope: "target",
      initially: { workspace: true, bot: false },
      accounts: [],
    })
    expect(newEntryRequest(targetPage, { ...draft, accounts: ["conn-1"] })).toEqual({
      source: { id: "catalog", input: { connector: "gmail" } },
      scope: { kind: "target", target: w1 },
      accounts: ["conn-1"],
      settings: {},
      permissions: {},
    })
  })

  it("sends the initial states only for a global entry", () => {
    const draft = startDraft(globalPage, kinds, "catalog", { connector: "gmail" })
    expect(newEntryRequest(globalPage, draft)).toMatchObject({
      scope: { kind: "global" },
      initially: { workspace: true, bot: false },
    })
  })
})

describe("the approval card", () => {
  const chat = {
    nodes: {
      values: () => [
        { kind: "assistant", data: {} },
        {
          kind: "tool-call",
          data: {
            root: {
              phase: "start" as const,
              callId: "c1",
              name: "agent",
              argsRaw: "{}",
              subCalls: [
                {
                  phase: "start" as const,
                  callId: "c2",
                  name: "gmail_send",
                  argsRaw: '{"to":"a@example.com","account":"Work"}',
                  subCalls: [],
                },
              ],
            },
          },
        },
      ],
    },
  }

  it("finds the call, also inside a sub call, and the ask with the same arguments", () => {
    const call = startedCallOf(chat, "c2")
    expect(call).toEqual({
      name: "gmail_send",
      argsRaw: '{"to":"a@example.com","account":"Work"}',
    })
    const ask = {
      id: "a1",
      toolName: "gmail_send",
      args: { account: "Work", to: "a@example.com" },
      connector: { en: "Gmail" },
      title: "Send a mail?",
      fields: [],
    }
    expect(askOf([ask], call)).toBe(ask)
    expect(askOf([{ ...ask, args: { to: "b@example.com" } }], call)).toBeUndefined()
    expect(askOf([ask], { name: "gmail_send", argsRaw: "{" })).toBeUndefined()
  })
})

describe("the sections of an entry", () => {
  it("adds the section of the target kind on a target page", () => {
    const entry = gmail()
    expect(entrySections({ kind: "target", target: { kind: "device", id: "d1" } }, entry)).toEqual([
      { slot: "connectorHub.entry.section", key: "catalog" },
      { slot: "connectorHub.entry.section", key: "gmail" },
      { slot: "connectorHub.entry.targetSection", key: "device" },
    ])
  })

  it("adds no section of a target kind on the global page", () => {
    expect(entrySections(globalPage, gmail())).toEqual([
      { slot: "connectorHub.entry.section", key: "catalog" },
      { slot: "connectorHub.entry.section", key: "gmail" },
    ])
  })

  it("shows the source section once when the entry has no separate connector", () => {
    expect(entrySections(targetPage, gmail({ connector: undefined }))).toEqual([
      { slot: "connectorHub.entry.section", key: "catalog" },
      { slot: "connectorHub.entry.targetSection", key: "workspace" },
    ])
  })
})
