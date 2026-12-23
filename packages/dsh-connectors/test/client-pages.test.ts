import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { FaceContext, type HubFace, publishFace } from "../src/client/face"
import { HUB_UI } from "../src/client/hub-ui"
import { en, ja } from "../src/client/i18n"
import { ConnectorAccountsPage } from "../src/client/index"
import { ApprovalDetail } from "../src/client/pages/ApprovalDetail"
import { CatalogPicker } from "../src/client/pages/CatalogPicker"
import { ConnectorsSettings, ConnectorTargetPage } from "../src/client/pages/ConnectorsSettings"
import { EntryDetail } from "../src/client/pages/EntryDetail"
import { TargetPage } from "../src/client/pages/TargetPage"
import { createSlotSeats, SlotSeat } from "../src/client/seats"
import type { EntryView, HubPage } from "../src/shared/hub-views"
import { fakeFace, gmail, overview, ready, t, text } from "./support/client"

const w1 = { kind: "workspace", id: "w1" }

const inFace = (face: HubFace, element: ReactElement) =>
  renderToStaticMarkup(createElement(FaceContext.Provider, { value: face }, element))

const globalPage = (over: Partial<HubPage> = {}): HubPage => ({
  subject: { kind: "global", targetKind: "workspace" },
  entries: [],
  catalog: [],
  ...over,
})

const withAccounts = (): EntryView["state"] => {
  const base = gmail().state
  if (base.kind !== "built") throw new Error("the fixture is not built")
  return {
    kind: "built",
    definition: { ...base.definition, accounts: { kind: "credential", provider: "google" } },
  }
}

const targetPage = (over: Partial<HubPage> = {}): HubPage => ({
  subject: { kind: "target", target: w1 },
  target: { ...w1, title: "notes" },
  entries: [],
  catalog: [],
  ...over,
})

describe("the dictionaries", () => {
  it("have the same keys in English and Japanese", () => {
    expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort())
    expect(JSON.stringify(ja)).not.toMatch(/\bSession\b/)
  })
})

describe("a connector page", () => {
  it("starts empty with a clear way to add a connector", () => {
    const { face } = fakeFace({ page: globalPage() })
    const html = inFace(face, createElement(TargetPage, { subject: globalPage().subject }))
    expect(html).toContain("All workspaces")
    expect(html).toContain("No connectors yet")
    expect(html).toContain("Add a connector")
    expect(html).toContain('aria-label="Add"')
  })

  it("groups a workspace page into the global entries and its own", () => {
    const page = targetPage({
      entries: [
        gmail({ switch: { on: false, overridden: true } }),
        gmail({ id: "e2", connector: "outline", scope: { kind: "target", target: w1 } }),
      ],
    })
    const { face } = fakeFace({ page })
    const html = inFace(face, createElement(TargetPage, { subject: page.subject }))
    expect(html).toContain('data-dshc-group="global"')
    expect(html).toContain('data-dshc-group="target"')
    expect(html).toContain("This workspace")
    expect(html).toContain("Use the global value")
    expect(html.match(/role="switch"/g)).toHaveLength(2)
  })

  it("shows a short status for an entry that cannot be turned on and locks its switch", () => {
    const page = targetPage({
      entries: [
        gmail({
          switch: { on: false, overridden: false },
          blocks: [{ kind: "capabilities", missing: ["process"] }],
        }),
      ],
    })
    const { face } = fakeFace({ page })
    const html = inFace(face, createElement(TargetPage, { subject: page.subject }))
    expect(html).toContain("Cannot turn on")
    expect(html).not.toContain("Needs running programs")
    expect(html).toMatch(/role="switch"[^>]*disabled=""/)
  })

  it("shows loading until the page arrives", () => {
    const { face } = fakeFace()
    expect(inFace(face, createElement(TargetPage, { subject: targetPage().subject }))).toContain(
      "Loading…",
    )
  })
})

describe("the settings page", () => {
  it("has tabs for all workspaces, one workspace and the accounts", () => {
    const { face } = fakeFace({ page: globalPage() })
    const html = renderToStaticMarkup(createElement(ConnectorsSettings, { face, close: () => {} }))
    expect(html).toContain("All workspaces")
    expect(html).toContain(">Workspace<")
    expect(html).toContain(">Accounts<")
  })
})

describe("the page for another plugin's target", () => {
  it("refuses to draw without the running platform", () => {
    expect(renderToStaticMarkup(createElement(ConnectorTargetPage, { target: w1 }))).toContain(
      "not running",
    )
  })

  it("draws the target page of the running platform", () => {
    const { face } = fakeFace({ page: targetPage() })
    const unpublish = publishFace(face)
    const html = renderToStaticMarkup(createElement(ConnectorTargetPage, { target: w1 }))
    unpublish()
    expect(html).toContain("notes")
    expect(html).toContain("No connectors yet")
  })
})

describe("the accounts page for another plugin", () => {
  it("refuses to draw without the running platform", () => {
    expect(renderToStaticMarkup(createElement(ConnectorAccountsPage))).toContain("not running")
  })

  it("draws the accounts page of the running platform", () => {
    const { face } = fakeFace()
    const unpublish = publishFace(face)
    const html = renderToStaticMarkup(createElement(ConnectorAccountsPage))
    unpublish()
    expect(html).toContain("Connected accounts")
    expect(html).toContain("No account providers are installed")
  })
})

describe("the catalog picker", () => {
  it("disables what is added or cannot work here, and says why", () => {
    const page = targetPage({
      catalog: [
        {
          id: "gmail",
          name: { en: "Gmail" },
          description: { en: "Mail." },
          icon: { kind: "builtin", name: "connector" },
          state: { kind: "added" },
        },
        {
          id: "desktop",
          name: { en: "Desktop" },
          description: { en: "Desktop." },
          icon: { kind: "builtin", name: "connector" },
          state: { kind: "unmet", block: { kind: "target-kind", allowed: ["bot"] } },
        },
        {
          id: "outline",
          name: { en: "Outline" },
          description: { en: "Wiki." },
          icon: { kind: "builtin", name: "connector" },
          state: { kind: "available" },
        },
      ],
    })
    const html = renderToStaticMarkup(
      createElement(CatalogPicker, {
        t,
        text,
        ui: HUB_UI,
        subject: page.subject,
        page,
        source: overview.sources[0] as (typeof overview.sources)[number],
        choose: () => {},
        cancel: () => {},
        explain: () => "Works only in: bots.",
      }),
    )
    expect(html).toContain("Added")
    expect(html).toContain("Already added here.")
    expect(html).toContain("Works only in: bots.")
    expect(html).toMatch(/data-dshc-catalog-item="outline"/)
    expect(html.match(/data-disabled=""/g)).toHaveLength(2)
  })
})

describe("the entry detail", () => {
  it("shows the switch, settings, tools, readiness and remove", () => {
    const entry = gmail({ readiness: { state: "failed", reason: "boom", at: 1 } })
    const page = targetPage({ entries: [entry] })
    const { face } = fakeFace({ page })
    const html = inFace(
      face,
      createElement(EntryDetail, { page, overview, entry, onBack: () => {} }),
    )
    expect(html).toContain("Gmail")
    expect(html).toContain("Added for All workspaces")
    expect(html).toContain("Signature")
    expect(html).toContain('data-dshc-tool="gmail_send"')
    expect(html).toContain("Boom.")
    expect(html).toContain("Retry")
    expect(html).toContain('data-dshc-remove-start=""')
  })

  it("offers to choose an account instead of a retry when the entry needs one", () => {
    const entry = gmail({
      readiness: {
        state: "unavailable",
        cause: "accounts",
        reason: "the connector needs an account, and no account is assigned",
      },
    })
    const page = targetPage({ entries: [entry] })
    const { face } = fakeFace({ page })
    const html = inFace(
      face,
      createElement(EntryDetail, { page, overview, entry, onBack: () => {} }),
    )
    expect(html).toContain("This connector needs an account.")
    expect(html).not.toContain("no account is assigned")
    expect(html).toContain('data-dshc-fix="accounts"')
    expect(html).not.toContain("Retry")
    expect(html.match(/Needs an account/g)).toHaveLength(2)
  })

  it("shows a calm row: one short status and the account line", () => {
    const entry = gmail({
      state: withAccounts(),
      readiness: { state: "unavailable", cause: "accounts", reason: "no account is assigned" },
    })
    const page = targetPage({ entries: [entry] })
    const { face } = fakeFace({ page })
    const html = inFace(face, createElement(TargetPage, { subject: page.subject }))
    expect(html.match(/Needs an account/g)).toHaveLength(1)
    expect(html).toContain("No account chosen")
    expect(html).not.toContain("no account is assigned")
    expect(html).not.toMatch(/data-tone="warning"[^>]*>No account chosen/)
  })

  it("shows an unfinished MCP entry by its name with a setup status", () => {
    const entry = gmail({
      source: "mcp",
      connector: "notes",
      title: { en: "Notes" },
      summary: "https://notes.example/mcp",
      state: { kind: "problem", problem: { en: "Load the tools first." }, unfinished: true },
      blocks: [
        { kind: "build-problem", problem: { en: "Load the tools first." }, unfinished: true },
      ],
    })
    const page = targetPage({ entries: [entry] })
    const { face } = fakeFace({ page })
    const html = inFace(face, createElement(TargetPage, { subject: page.subject }))
    expect(html).toContain(">Notes<")
    expect(html).toContain("Setup needed")
    expect(html).toContain("https://notes.example/mcp")
  })

  it("asks for consent with the command, folder and environment names", () => {
    const entry = gmail({
      consents: [
        { entryId: "e1", digest: "d1", argv: ["npx", "server"], cwd: "/work", envKeys: ["TOKEN"] },
      ],
    })
    const page = targetPage({ entries: [entry] })
    const { face } = fakeFace({ page })
    const html = inFace(
      face,
      createElement(EntryDetail, { page, overview, entry, onBack: () => {} }),
    )
    expect(html).toContain("npx server")
    expect(html).toContain("/work")
    expect(html).toContain("TOKEN")
    expect(html).toContain("Grant")
    expect(html).toContain("Revoke consent")
  })

  it("draws the seats of the entry sections and of the target kind", () => {
    const entry = gmail()
    const page = targetPage({ entries: [entry] })
    const { face } = fakeFace({ page })
    const html = inFace(
      face,
      createElement(EntryDetail, { page, overview, entry, onBack: () => {} }),
    )
    expect(html).toContain('data-dshc-seat="connectorHub.entry.targetSection"')
    expect(html).toContain('data-dshc-seat="connectorHub.entry.section"')
    expect(
      inFace(
        face,
        createElement(EntryDetail, {
          page: globalPage({ entries: [entry] }),
          overview,
          entry,
          onBack: () => {},
        }),
      ),
    ).not.toContain('data-dshc-seat="connectorHub.entry.targetSection"')
  })
})

describe("the approval card detail", () => {
  const chat = (name: string, argsRaw: string) => ({
    nodes: {
      values: () => [
        {
          kind: "tool-call",
          data: { root: { phase: "start", callId: "c1", name, argsRaw, subCalls: [] } },
        },
      ],
    },
  })
  const useChatOf =
    (snapshot: ReturnType<typeof chat>) =>
    <T>(selector: (value: never) => T): T =>
      selector(snapshot as never)

  it("shows the tool's preview fields", () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalDetail, {
        t,
        callId: "c1",
        useChat: useChatOf(chat("gmail_send", '{"to":"a@example.com"}')),
        asks: ready({
          asks: [
            {
              id: "a1",
              toolName: "gmail_send",
              args: { to: "a@example.com" },
              connector: { en: "Gmail" },
              account: "Work",
              title: "Send a mail to a@example.com?",
              fields: [{ label: "Subject", value: "Hello" }],
            },
          ],
        }),
      }),
    )
    expect(html).toContain("Send a mail to a@example.com?")
    expect(html).toContain("Subject")
    expect(html).toContain("Hello")
    expect(html).toContain("Work")
  })

  it("keeps DSH's own command for other tools", () => {
    const html = renderToStaticMarkup(
      createElement(ApprovalDetail, {
        t,
        callId: "c1",
        useChat: useChatOf(chat("bash", '{"command":"ls -la"}')),
        asks: ready({ asks: [] }),
      }),
    )
    expect(html).toBe("ls -la")
  })
})

describe("a slot seat", () => {
  it("shows its fallback until a host renders the slot", () => {
    const seats = createSlotSeats()
    const html = renderToStaticMarkup(
      createElement(SlotSeat, {
        seats,
        slot: "connectorHub.source.input",
        entryKey: "mcp",
        owner: {},
        fallback: "no screen",
      }),
    )
    expect(html).toContain("no screen")
    const leave = seats.host()
    expect(
      renderToStaticMarkup(
        createElement(SlotSeat, {
          seats,
          slot: "x",
          entryKey: "y",
          owner: {},
          fallback: "no screen",
        }),
      ),
    ).not.toContain("no screen")
    leave()
  })

  it("lets a host take and release seats", () => {
    const seats = createSlotSeats()
    const listener = vi.fn()
    seats.subscribe(listener)
    const element = {} as HTMLElement
    const ticket = seats.take({ element, slot: "s", entryKey: "k", owner: {}, fallback: null })
    expect(seats.getSnapshot().map((seat) => seat.entryKey)).toEqual(["k"])
    ticket.leave()
    expect(seats.getSnapshot()).toEqual([])
    expect(listener).toHaveBeenCalledTimes(2)
  })
})

describe("the icon of a connector", () => {
  const icon = { kind: "image" as const, url: "data:image/svg+xml,%3Csvg%2F%3E" }
  const withIcon = (): EntryView => {
    const base = gmail()
    if (base.state.kind !== "built") throw new Error("the fixture is not built")
    return gmail({ state: { kind: "built", definition: { ...base.state.definition, icon } } })
  }
  const img = /<img src="data:image\/svg\+xml,%3Csvg%2F%3E"/

  it("is drawn in the catalog, the list row and the detail header", () => {
    const entry = withIcon()
    const page = targetPage({
      entries: [entry],
      catalog: [
        {
          id: "gmail",
          name: { en: "Gmail" },
          description: { en: "Mail." },
          icon,
          state: { kind: "available" },
        },
      ],
    })
    const { face } = fakeFace({ page })
    const catalog = renderToStaticMarkup(
      createElement(CatalogPicker, {
        t,
        text,
        ui: HUB_UI,
        subject: page.subject,
        page,
        source: overview.sources[0] as (typeof overview.sources)[number],
        choose: () => {},
        cancel: () => {},
        explain: () => "",
      }),
    )
    expect(catalog).toMatch(img)
    expect(inFace(face, createElement(TargetPage, { subject: page.subject }))).toMatch(img)
    expect(
      inFace(face, createElement(EntryDetail, { page, overview, entry, onBack: () => {} })),
    ).toMatch(img)
  })

  it("falls back to the source icon while the entry is not built", () => {
    const entry = gmail({ source: "mcp", state: { kind: "problem", problem: { en: "x" } } })
    const page = targetPage({ entries: [entry] })
    const { face } = fakeFace({ page })
    const html = inFace(face, createElement(TargetPage, { subject: page.subject }))
    expect(html).toContain('data-kind="builtin"')
    expect(html).not.toContain("<img")
  })
})
