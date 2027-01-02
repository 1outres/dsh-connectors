import { vi } from "vitest"
import type { Translate } from "../../src/client/dsh"
import type { HubFace } from "../../src/client/face"
import type { HubClient, Loaded } from "../../src/client/feeds"
import { HUB_UI } from "../../src/client/hub-ui"
import { en } from "../../src/client/i18n"
import { constant, type Observable } from "../../src/client/observable"
import { createSlotSeats } from "../../src/client/seats"
import type { ConnectionsSnapshot, ConnectorText } from "../../src/contract"
import type {
  AsksSnapshot,
  EntryView,
  HubOverview,
  HubPage,
  InquiriesSnapshot,
} from "../../src/shared/hub-views"
import type { McpEntryView } from "../../src/shared/mcp-views"

export const translateWith =
  (dictionary: Readonly<Record<string, string>>): Translate =>
  (key, params) => {
    const template = dictionary[key]
    if (template === undefined) throw new Error(`no text for ${key}`)
    return template.replace(/\{(\w+)\}/g, (_match, name: string) =>
      String(params?.[name] ?? `{${name}}`),
    )
  }

export const t: Translate = translateWith(en)

export const text = (value: ConnectorText) => value.en

export const ready = <T>(value: T): Observable<Loaded<T>> => constant({ status: "ready", value })

export const workspaceKind = { id: "workspace", name: { en: "Workspace" }, ownsScope: true }

export const overview: HubOverview = {
  kinds: [workspaceKind],
  targets: [
    { kind: "workspace", id: "w1", title: "notes" },
    { kind: "workspace", id: "w2", title: "code" },
  ],
  sources: [
    {
      id: "catalog",
      label: { en: "Connector" },
      description: { en: "Add a connector from the catalog." },
      icon: { kind: "builtin", name: "connector" },
    },
    {
      id: "mcp",
      label: { en: "MCP" },
      description: { en: "Add an MCP server." },
      icon: { kind: "builtin", name: "mcp" },
    },
  ],
}

export const noAccounts: ConnectionsSnapshot = {
  providers: [],
  connections: [],
  attempts: [],
  removals: [],
}

export interface FaceOptions {
  readonly page?: HubPage
  readonly accounts?: ConnectionsSnapshot
  readonly asks?: AsksSnapshot
  readonly mcp?: McpEntryView
  readonly inquiries?: InquiriesSnapshot
}

export function fakeFace(options: FaceOptions = {}) {
  const ok = { ok: true as const, entryId: "e1" }
  const entries = {
    addEntry: vi.fn(async () => ok),
    removeEntry: vi.fn(async () => ok),
    setInput: vi.fn(async () => ok),
    editEntry: vi.fn(async () => ok),
    settingChoices: vi.fn(async () => ({ accounts: [] })),
    retry: vi.fn(async () => ok),
    grantConsent: vi.fn(async () => ok),
    revokeConsent: vi.fn(async () => ok),
  }
  const mcpActions = {
    discover: vi.fn(async () => {}),
    loadTools: vi.fn(async () => {}),
    pinTools: vi.fn(async () => {}),
    acceptChanges: vi.fn(async () => ({ differences: [] })),
  }
  const inquiryActions = { answer: vi.fn(async () => ({ ok: true as const })) }
  const client: HubClient = {
    overview: ready(overview),
    page: () =>
      options.page === undefined ? constant({ status: "loading" as const }) : ready(options.page),
    accounts: ready(options.accounts ?? noAccounts),
    attempt: () => constant({ status: "loading" as const }),
    asks: ready(options.asks ?? { asks: [] }),
    entries,
    accountActions: {} as HubClient["accountActions"],
    mcp: () =>
      options.mcp === undefined
        ? ready({ kind: "missing" as const })
        : ready({ kind: "entry" as const, view: options.mcp }),
    mcpActions,
    inquiries: ready(options.inquiries ?? { inquiries: [] }),
    inquiryActions,
  }
  const face: HubFace = { client, seats: createSlotSeats(), ui: HUB_UI, t, text }
  return { face, entries, mcpActions, inquiryActions }
}

export const gmail = (over: Partial<EntryView> = {}): EntryView => ({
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
      icon: { kind: "builtin", name: "connector" },
      settings: [
        {
          key: "signature",
          kind: "text",
          label: { en: "Signature" },
          agent: { note: "The signature.", change: "free" },
          default: "",
          maxLength: 40,
        },
      ],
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
  base: { accounts: [], settings: {}, permissions: {} },
  initially: { workspace: true },
  values: { accounts: [], settings: { signature: "" }, permissions: { send: "ask" } },
  consents: [],
  ...over,
})
