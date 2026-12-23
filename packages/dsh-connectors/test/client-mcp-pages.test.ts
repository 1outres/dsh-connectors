import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { HUB_UI } from "../src/client/hub-ui"
import { InquiriesNotice } from "../src/client/inquiries/InquiriesNotice"
import { inquiriesForPage } from "../src/client/inquiries/model"
import { McpInput } from "../src/client/mcp/McpInput"
import { McpSection } from "../src/client/mcp/McpSection"
import type { ConnectionsSnapshot } from "../src/contract"
import type { EntryView, HubPage, InquiryView } from "../src/shared/hub-views"
import type { McpEntryView } from "../src/shared/mcp-views"
import { fakeFace, gmail, overview, text } from "./support/client"

const page: HubPage = {
  subject: { kind: "global", targetKind: "workspace" },
  entries: [gmail()],
  catalog: [],
}

const mcpSource = overview.sources[1] ?? overview.sources[0]

function input() {
  if (mcpSource === undefined) throw new Error("the overview has no sources")
  const { face } = fakeFace({ page })
  return renderToStaticMarkup(
    createElement(McpInput, {
      face,
      subject: page.subject,
      page,
      source: mcpSource,
      ui: HUB_UI,
      text,
      choose: vi.fn(),
      cancel: vi.fn(),
      explain: () => "",
    }),
  )
}

const draftEntry = (over: Partial<EntryView> = {}): EntryView =>
  gmail({
    id: "m1",
    source: "mcp",
    connector: "notes",
    input: {},
    summary: "https://notes.example/mcp",
    state: { kind: "problem", problem: { en: "Not finished." } },
    ...over,
  })

const mcpView = (over: Partial<McpEntryView> = {}): McpEntryView => ({
  entryId: "m1",
  serverId: "notes",
  name: "Notes",
  transport: "http",
  auth: "none",
  load: "server",
  phase: "draft",
  ...over,
})

function section(view: McpEntryView, accounts?: ConnectionsSnapshot, entry = draftEntry()) {
  const { face } = fakeFace({ page, mcp: view, ...(accounts === undefined ? {} : { accounts }) })
  return renderToStaticMarkup(
    createElement(McpSection, {
      face,
      subject: page.subject,
      entry,
      ui: HUB_UI,
      text,
      setInput: vi.fn(),
    }),
  )
}

describe("the MCP form", () => {
  it("asks for the server, how to connect and how to sign in, and waits for an ID", () => {
    const html = input()
    expect(html).toContain('data-dshc-mcp-field="name"')
    expect(html).toContain('data-dshc-mcp-field="id"')
    expect(html).toContain('data-dshc-mcp-field="url"')
    expect(html).toContain('data-dshc-mcp-field="headers"')
    expect(html).toContain('data-dshc-mcp-field="auth"')
    expect(html).toContain("Local program")
    expect(html).toContain("OAuth")
    expect(html).toContain('data-dshc-mcp-issue="id-empty"')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-dshc-mcp-continue=""/)
  })
})

describe("the MCP section of an entry", () => {
  it("shows a draft without tools, says why, and offers to load them", () => {
    const html = section(mcpView())
    expect(html).toContain('data-dshc-mcp-section="draft"')
    expect(html).toContain("Draft")
    expect(html).toContain("This MCP server has no tools yet.")
    expect(html).toContain('data-dshc-mcp-load="load"')
    expect(html).toContain("https://notes.example/mcp")
  })

  it("lets the owner choose a permission per loaded tool and save them", () => {
    const html = section(
      mcpView({
        tools: [
          {
            mcpName: "Read Note",
            name: "read_note",
            description: "Read a note",
            readOnly: true,
            permission: "allow",
          },
          { mcpName: "bad", description: "Bad", readOnly: false, unusable: "no schema" },
        ],
      }),
    )
    expect(html).toContain('data-dshc-mcp-permission="Read Note"')
    expect(html).toContain("Read only")
    expect(html).toContain("no schema")
    expect(html).toContain('data-dshc-mcp-save=""')
    expect(html).toContain('data-dshc-mcp-load="reload"')
  })

  it("asks to sign in first for a server with an API key and shows the account chooser", () => {
    const accounts: ConnectionsSnapshot = {
      providers: [
        {
          id: "mcp-notes",
          name: "Notes",
          method: "credential",
          services: [],
        } as unknown as ConnectionsSnapshot["providers"][number],
      ],
      connections: [],
      attempts: [],
      removals: [],
    }
    const html = section(
      mcpView({ auth: "header", provider: "mcp-notes", load: "account" }),
      accounts,
    )
    expect(html).toContain('data-dshc-accounts="mcp-notes"')
    expect(html).toContain("Sign in above and choose an account first.")
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-dshc-mcp-load="load"/)
  })

  it("asks for an account of a local program that reads account variables", () => {
    const accounts: ConnectionsSnapshot = {
      providers: [
        {
          id: "mcp-files",
          name: "Files",
          method: { kind: "secret", fields: [] },
          services: [],
          development: false,
        },
      ],
      connections: [],
      attempts: [],
      removals: [],
    }
    const html = section(
      mcpView({ transport: "stdio", provider: "mcp-files", load: "target" }),
      accounts,
    )
    expect(html).toContain('data-dshc-accounts="mcp-files"')
    expect(html).toContain("Sign in above and choose an account first.")
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-dshc-mcp-load="load"/)
  })

  it("says when the OAuth sign-in server is not found and offers to look for it", () => {
    const html = section(mcpView({ auth: "oauth", provider: "mcp-notes", load: "account" }))
    expect(html).toContain("The sign-in server of this MCP server is not found yet.")
    expect(html).toContain('data-dshc-mcp-discover=""')
    expect(html).not.toContain("data-dshc-accounts")
  })

  it("asks to review a waiting program before loading the tools of a local program", () => {
    const html = section(
      mcpView({ transport: "stdio", load: "target" }),
      undefined,
      draftEntry({
        consents: [
          {
            entryId: "m1",
            digest: "d1",
            argv: ["node", "server.js"],
            cwd: "/work",
            envKeys: [],
          },
        ],
      }),
    )
    expect(html).toContain('data-dshc-mcp-consent=""')
    expect(html).toContain("Review it in Programs on this computer above")
    expect(html).toContain('data-dshc-fix="consent"')
  })

  it("asks to accept changed tools", () => {
    const html = section(mcpView({ phase: "changed", tools: [] }))
    expect(html).toContain("Tools changed")
    expect(html).toContain("Its tools are paused until you accept the change.")
    expect(html).toContain('data-dshc-mcp-load="accept"')
  })

  it("lists the tools it does not use once the server is active", () => {
    const html = section(
      mcpView({
        phase: "active",
        tools: [{ mcpName: "bad", description: "Bad", readOnly: false, unusable: "no schema" }],
      }),
    )
    expect(html).toContain('data-dshc-mcp-tools="active"')
    expect(html).toContain("Not used")
  })

  it("shows how many tools the server has and how many are usable", () => {
    const html = section(
      mcpView({
        phase: "active",
        tools: [
          {
            mcpName: "Read Note",
            name: "read_note",
            description: "Read a note",
            readOnly: true,
            permission: "allow",
          },
          { mcpName: "bad", description: "Bad", readOnly: false, unusable: "no schema" },
        ],
      }),
    )
    expect(html).toContain(
      "2 tools from the server, 1 usable. Choose what each may do in Tools above.",
    )
  })

  it("shows only the server count when every tool is usable", () => {
    const html = section(
      mcpView({
        phase: "active",
        tools: [
          {
            mcpName: "Read Note",
            name: "read_note",
            description: "Read a note",
            readOnly: true,
            permission: "allow",
          },
          {
            mcpName: "Write Note",
            name: "write_note",
            description: "Write a note",
            readOnly: false,
            permission: "ask",
          },
        ],
      }),
    )
    expect(html).toContain("2 tools from the server. Choose what each may do in Tools above.")
  })
})

const inquiry = (over: Partial<InquiryView> = {}): InquiryView => ({
  id: "inq-1",
  title: { en: "Allow mail from a@example.com?" },
  body: "3 messages are waiting.",
  choices: [
    { id: "allow", label: { en: "Allow" }, tone: "allow" },
    { id: "deny", label: { en: "Deny" }, tone: "deny" },
  ],
  context: { connectionId: "c1" },
  createdAt: 1,
  expiresAt: Date.now() + 3 * 24 * 60 * 60_000,
  ...over,
})

describe("the inquiries on a connector page", () => {
  it("shows open inquiries with their choices", () => {
    const { face } = fakeFace({ page, inquiries: { inquiries: [inquiry()] } })
    const html = renderToStaticMarkup(
      createElement(InquiriesNotice, { face, subject: page.subject, page, ui: HUB_UI, text }),
    )
    expect(html).toContain("Waiting for your answer")
    expect(html).toContain("Allow mail from a@example.com?")
    expect(html).toContain('data-dshc-inquiry-choice="allow"')
    expect(html).toContain('data-dshc-inquiry-choice="deny"')
    expect(html).toContain("3 days left")
  })

  it("draws nothing when nothing waits", () => {
    const { face } = fakeFace({ page })
    expect(
      renderToStaticMarkup(
        createElement(InquiriesNotice, { face, subject: page.subject, page, ui: HUB_UI, text }),
      ),
    ).toBe("")
  })

  it("keeps on a target page only the inquiries of its entries and accounts", () => {
    const targetPage: HubPage = {
      subject: { kind: "target", target: { kind: "workspace", id: "w1" } },
      entries: [gmail({ values: { accounts: ["c1"], settings: {}, permissions: {} } })],
      catalog: [],
    }
    const shown = inquiriesForPage(
      [
        inquiry({ id: "a" }),
        inquiry({ id: "b", context: { connectionId: "c2" } }),
        inquiry({ id: "c", context: { entryId: "e1" } }),
        inquiry({ id: "d", context: { entryId: "other" } }),
        inquiry({ id: "e", context: {} }),
      ],
      targetPage,
    )
    expect(shown.map((item) => item.id)).toEqual(["a", "c", "e"])
    expect(
      inquiriesForPage([inquiry({ id: "b", context: { connectionId: "c2" } })], page),
    ).toHaveLength(1)
  })
})
