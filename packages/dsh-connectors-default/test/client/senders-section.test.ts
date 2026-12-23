import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import type { ClientContext } from "../../src/client/dsh"
import type { Loaded, SendersClient } from "../../src/client/feed"
import { en, ja, type MessageKey } from "../../src/client/i18n"
import { apply, SENDER_SECTION_KEYS } from "../../src/client/index"
import { SENDERS_CLIENT_REMOTE } from "../../src/client/remote"
import { SendersSection } from "../../src/client/SendersSection"
import { SENDERS_REMOTE_CONTRIBUTION } from "../../src/mail/host/remote/registration"
import type { SenderPolicyView, SendersSnapshot } from "../../src/mail/shared/senders"
import { FAKE_UI } from "./fake-ui"

const t = (key: string, params?: Record<string, unknown>) => {
  const template = en[key as MessageKey]
  if (template === undefined) throw new Error(`no English text for ${key}`)
  return template.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ""))
}

const view: SenderPolicyView = {
  connectionId: "c1",
  account: "ann@example.com",
  policy: {
    unknown: "ask",
    rules: [
      {
        match: { kind: "domain", value: "example.com" },
        verdict: "allow",
        decidedAt: 1,
        origin: { surface: "channel", who: "owner-1", place: "Discord" },
      },
    ],
  },
  inquiries: [
    {
      id: "h1",
      connectionId: "c1",
      account: "ann@example.com",
      connector: { id: "gmail" },
      address: "bob@other.com",
      domain: "other.com",
      choices: ["allow-address"],
      waiting: 1,
      samples: [],
      createdAt: 1,
      updatedAt: 1,
      expiresAt: 2,
      status: { state: "pending" },
    },
  ],
}

function client(loaded: Loaded<SendersSnapshot>): SendersClient {
  return {
    snapshot: { getSnapshot: () => loaded, subscribe: () => () => {} },
    setUnknown: vi.fn(),
    putRules: vi.fn(),
    removeRule: vi.fn(),
  }
}

function render(accounts: readonly string[], loaded: Loaded<SendersSnapshot>) {
  return renderToStaticMarkup(
    createElement(SendersSection, {
      senders: client(loaded),
      t,
      ui: FAKE_UI,
      text: (value) => value.en,
      subject: { kind: "global", targetKind: "workspace" },
      setInput: vi.fn(),
      entry: {
        id: "e1",
        source: "catalog",
        connector: "gmail",
        input: { connector: "gmail" },
        scope: { kind: "global" },
        createdAt: 1,
        state: { kind: "source-missing" },
        switch: { on: true, overridden: false },
        blocks: [],
        active: true,
        base: { accounts: [...accounts], settings: {}, permissions: {} },
        initially: {},
        values: { accounts: [...accounts], settings: {}, permissions: {} },
        consents: [],
      },
    }),
  )
}

describe("the sender policy section", () => {
  it("shows the rule for unknown senders, the rules and the waiting senders of each account", () => {
    const html = render(["c1"], { status: "ready", value: { accounts: [view] } })
    expect(html).toContain("Who may write: ann@example.com")
    expect(html).toContain("Their mail is held until you allow or deny the sender.")
    expect(html).toContain('data-dshd-senders-rule="example.com"')
    expect(html).toContain('data-dshd-senders-remove="example.com"')
    expect(html).toContain("owner-1 in Discord")
    expect(html).toContain("1 senders are waiting for your answer.")
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-dshd-senders-submit=""/)
  })

  it("asks for an account first", () => {
    expect(render([], { status: "loading" })).toContain("Choose an account above")
  })

  it("says when the rules cannot be read", () => {
    expect(render(["c1"], { status: "failed", message: "down" })).toContain(
      "The sender rules cannot be shown: down",
    )
  })
})

describe("the default package's browser bundle", () => {
  it("has the same keys in English and Japanese", () => {
    expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort())
  })

  it("mounts the endpoints the Host registers and adds a section for each mail connector", () => {
    expect(SENDERS_CLIENT_REMOTE.descriptors.map((descriptor) => descriptor.id)).toEqual(
      SENDERS_REMOTE_CONTRIBUTION.invocations.map((invocation) => invocation.id),
    )
    const registered: Record<string, unknown>[] = []
    const ctx = {
      effect: (effect: () => unknown) => effect(),
      get: () => ({}),
      slots: {
        inject: (_key: string, register: () => () => void) => register(),
        register: (options: Record<string, unknown>) => {
          registered.push(options)
          return () => {}
        },
      },
      locale: { register: () => () => {}, bind: () => t },
      remote: { $mount: async () => async () => {} },
      connection: { generation: { getSnapshot: () => undefined, subscribe: () => () => {} } },
    } as unknown as ClientContext
    const head = { append: vi.fn() }
    vi.stubGlobal("document", { head, createElement: () => ({ dataset: {}, remove: () => {} }) })
    apply(ctx)
    vi.unstubAllGlobals()
    expect(registered.map((options) => [options.name, options.key])).toEqual(
      SENDER_SECTION_KEYS.map((key) => ["connectorHub.entry.section", key]),
    )
    expect(SENDER_SECTION_KEYS).toEqual(["gmail", "protonmail"])
  })
})
