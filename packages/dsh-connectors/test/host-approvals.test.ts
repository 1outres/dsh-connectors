import { describe, expect, it } from "vitest"
import {
  type AnyConnectorDefinition,
  type ConnectorJson,
  connectorTools,
  defineConnector,
  type PendingCall,
  type TargetKind,
} from "../src/contract"
import type { InlineApprovalRequest, InlineApprovals } from "../src/host/approval"
import { catalogSource } from "../src/host/catalog-source"
import { connectionInfo, type FakeConnections, fakeConnections } from "./support/connections"
import { addCatalogEntry, emptyValues, hubFixture, target, targetKind } from "./support/hub"

const bot = target("b1", "bot")

interface ExecutedCall {
  readonly args: unknown
  readonly trigger: unknown
  readonly snapshot: unknown
  readonly connection?: string
}

function wikiTools(calls: ExecutedCall[]) {
  const { tool } = connectorTools<unknown, undefined>()
  return [
    tool({
      name: "edit",
      description: "Edit a page.",
      parameters: { page: { type: "string", required: true } },
      permission: { default: "ask" },
      ask: { waitMs: 100, ttlMs: 1_000 },
      async snapshot(args) {
        return { page: args.page, revision: 7 }
      },
      preview: (args) => ({ title: `Edit ${args.page} at revision 7?`, fields: [] }),
      async recheck(_args, run) {
        if (
          run.trigger.kind === "approval" &&
          (run.trigger.snapshot as { revision?: number } | undefined)?.revision === 7
        ) {
          return { proceed: true }
        }
        return { proceed: false, reason: "the page changed" }
      },
      async execute(args, run) {
        calls.push({
          args,
          trigger: run.trigger,
          snapshot: run.trigger.kind === "approval" ? run.trigger.snapshot : undefined,
          ...(run.connection === undefined ? {} : { connection: run.connection.info.id }),
        })
        return { text: `edited ${args.page}` }
      },
    }),
    tool({
      name: "read",
      description: "Read a page.",
      parameters: { page: { type: "string", required: true } },
      permission: { default: "ask" },
      snapshot: async (args) => ({ page: args.page }),
      preview: (args) => ({ title: `Read ${args.page}?`, fields: [] }),
      execute: async (args) => ({ text: `read ${args.page}` }),
    }),
    tool({
      name: "broken",
      description: "Broken preview.",
      parameters: {},
      permission: { default: "ask" },
      preview: () => ({ title: " ", fields: [] }),
      execute: async () => ({ text: "never" }),
    }),
  ]
}

function setup(
  options: {
    readonly approvals?: InlineApprovals | (() => InlineApprovals | undefined)
    readonly approval?: TargetKind["approval"]
    readonly connections?: FakeConnections
    readonly now?: () => number
  } = {},
) {
  const connections =
    options.connections ??
    fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test"), connectionInfo("c2", "bob@acme.test")],
      usable: ["c1", "c2"],
    })
  const fixture = hubFixture({
    connections: connections.gateway,
    ...(options.approvals === undefined ? {} : { inlineApprovals: options.approvals }),
    ...(options.now === undefined ? {} : { now: options.now }),
  })
  const calls: ExecutedCall[] = []
  const wiki: AnyConnectorDefinition = defineConnector({
    id: "wiki",
    name: { en: "Wiki", ja: "ウィキ" },
    description: { en: "A wiki." },
    icon: { kind: "builtin", name: "book" },
    accounts: { kind: "oauth", provider: "acme", scopes: ["wiki"] },
    tools: wikiTools(calls),
  })
  fixture.hub.registerSource(catalogSource)
  fixture.hub.registerConnector(wiki)
  const kind = fixture.hub.registerTargetKind(
    targetKind({
      id: "bot",
      targets: [bot],
      ...(options.approval === undefined ? {} : { approval: options.approval }),
    }),
  )
  const add = async () =>
    addCatalogEntry(
      { hub: fixture.hub, fixture, kind, bot1: bot, bot2: bot, wiki, catalog: undefined as never },
      "wiki",
      { kind: "global" },
      {
        initially: { bot: true },
        base: emptyValues({ accounts: ["c1", "c2"] }),
      },
    )
  const call = (
    toolName: string,
    args: ConnectorJson,
    extra: { readonly signal?: AbortSignal } = {},
  ) =>
    kind.surface(bot).call({
      sessionId: "s1",
      toolName,
      args,
      signal: extra.signal ?? new AbortController().signal,
    })
  return { fixture, hub: fixture.hub, kind, calls, add, call, connections, wiki }
}

describe("inline approvals", () => {
  it("asks with the connector, account and preview, then runs with the snapshot", async () => {
    const requests: InlineApprovalRequest[] = []
    const s = setup({
      approvals: {
        async request(request) {
          requests.push(request)
          return "allowed-once"
        },
      },
    })
    await s.add()
    const reply = await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    expect(reply).toEqual({ kind: "result", result: { text: "edited p" } })
    expect(requests).toEqual([
      {
        sessionId: "s1",
        toolName: "wiki_edit",
        reason: "Wiki as ann@acme.test: Edit p at revision 7?",
        displayReason: {
          en: "Wiki as ann@acme.test: Edit p at revision 7?",
          ja: "ウィキ（ann@acme.test として）: Edit p at revision 7?",
        },
        signal: expect.any(AbortSignal),
      },
    ])
    expect(s.calls).toEqual([
      {
        args: { page: "p" },
        trigger: { kind: "approval", approvedAt: 1000, snapshot: { page: "p", revision: 7 } },
        snapshot: { page: "p", revision: 7 },
        connection: "c1",
      },
    ])
  })

  it("shows the call's preview to the browser while the user decides", async () => {
    const shown: unknown[] = []
    const s = setup({
      approvals: {
        async request() {
          shown.push(s.fixture.runtime.asks.list())
          return "allowed-once"
        },
      },
    })
    let changes = 0
    s.fixture.runtime.asks.subscribe(() => {
      changes++
    })
    await s.add()
    await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    expect(shown).toEqual([
      [
        {
          id: expect.any(String),
          toolName: "wiki_edit",
          args: { account: "ann@acme.test", page: "p" },
          connector: { en: "Wiki", ja: "ウィキ" },
          account: "ann@acme.test",
          title: "Edit p at revision 7?",
          fields: [],
        },
      ],
    ])
    expect(s.fixture.runtime.asks.list()).toEqual([])
    expect(changes).toBe(2)
  })

  it("names the account with its label and email when they differ", async () => {
    const requests: InlineApprovalRequest[] = []
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test", "Ann")],
      usable: ["c1"],
    })
    const s = setup({
      connections,
      approvals: {
        async request(request) {
          requests.push(request)
          return "allowed-once"
        },
      },
    })
    await s.add()
    await s.call("wiki_edit", { account: "Ann", page: "p" })
    expect(requests[0]?.reason).toBe("Wiki as Ann <ann@acme.test>: Edit p at revision 7?")
  })

  it("returns a not-run result when the user rejects, cancels or cannot be asked", async () => {
    let outcome: "allowed-once" | "rejected" | "cancelled" | "unavailable" = "rejected"
    const s = setup({
      approvals: {
        async request() {
          return outcome
        },
      },
    })
    await s.add()
    expect(await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toEqual({
      kind: "result",
      result: {
        text: "wiki_edit did not run: it needs the user's approval, and the user did not give it. Approval prompts may be turned off in this session.",
        data: { status: "not-run", reason: "rejected" },
      },
    })
    outcome = "cancelled"
    expect(await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toMatchObject({
      kind: "result",
      result: { data: { status: "not-run", reason: "cancelled" } },
    })
    outcome = "unavailable"
    expect(await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toMatchObject({
      kind: "result",
      result: { data: { status: "not-run", reason: "unavailable" } },
    })
    expect(s.calls).toEqual([])
  })

  it("refuses clearly when there is no approval service or the preview is invalid", async () => {
    const missing = setup({ approvals: () => undefined })
    await missing.add()
    expect(await missing.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toEqual({
      kind: "refused",
      reason:
        "wiki_edit needs the user's approval before it runs, but this DeepSeek Harness has no approval service, so it did not run.",
    })
    expect(missing.calls).toEqual([])
    const invalid = setup({ approvals: { request: async () => "allowed-once" } })
    await invalid.add()
    expect(await invalid.call("wiki_broken", { account: "ann@acme.test" })).toEqual({
      kind: "refused",
      reason: "wiki_broken: the preview has no title",
    })
    expect(invalid.calls).toEqual([])
  })

  it("refuses when the approval question fails and when the snapshot fails", async () => {
    const s = setup({
      approvals: {
        async request() {
          throw new Error("approval.request() outside an open turn")
        },
      },
    })
    await s.add()
    expect(await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toEqual({
      kind: "refused",
      reason:
        "wiki_edit could not ask the user for approval: approval.request() outside an open turn",
    })
    const { tool } = connectorTools<unknown, undefined>()
    const snappy: AnyConnectorDefinition = defineConnector({
      id: "snappy",
      name: { en: "Snappy" },
      description: { en: "Snappy." },
      icon: { kind: "builtin", name: "book" },
      tools: [
        tool({
          name: "act",
          description: "Act.",
          parameters: {},
          permission: { default: "ask" },
          snapshot: async () => {
            throw new Error("the page is not there")
          },
          preview: () => ({ title: "Act?", fields: [] }),
          execute: async () => ({ text: "ran" }),
        }),
      ],
    })
    s.hub.registerConnector(snappy)
    await addCatalogEntry(
      {
        hub: s.hub,
        fixture: s.fixture,
        kind: s.kind,
        bot1: bot,
        bot2: bot,
        wiki: snappy,
        catalog: undefined as never,
      },
      "snappy",
      { kind: "global" },
      { initially: { bot: true } },
    )
    expect(await s.call("snappy_act", {})).toEqual({
      kind: "refused",
      reason: "snappy_act could not read what this call concerns: the page is not there",
    })
  })

  it("stops when recheck refuses", async () => {
    const { tool } = connectorTools<unknown, undefined>()
    const second: AnyConnectorDefinition = defineConnector({
      id: "second",
      name: { en: "Second" },
      description: { en: "Second." },
      icon: { kind: "builtin", name: "book" },
      tools: [
        tool({
          name: "act",
          description: "Act.",
          parameters: {},
          permission: { default: "ask" },
          snapshot: async () => ({ at: 1 }),
          preview: () => ({ title: "Act?", fields: [] }),
          recheck: async () => ({ proceed: false, reason: "the page is gone" }),
          execute: async () => ({ text: "ran" }),
        }),
      ],
    })
    const s = setup({ approvals: { request: async () => "allowed-once" } })
    s.hub.registerConnector(second)
    await addCatalogEntry(
      {
        hub: s.hub,
        fixture: s.fixture,
        kind: s.kind,
        bot1: bot,
        bot2: bot,
        wiki: second,
        catalog: undefined as never,
      },
      "second",
      { kind: "global" },
      { initially: { bot: true } },
    )
    expect(await s.call("second_act", {})).toEqual({
      kind: "refused",
      reason: "the page is gone",
    })
  })

  it("revalidates the permission and account after the user decides", async () => {
    let during: (() => Promise<void>) | undefined
    const approvals: InlineApprovals = {
      async request() {
        await during?.()
        return "allowed-once"
      },
    }
    const s = setup({ approvals: () => approvals })
    const entry = await s.add()
    during = async () => {
      await s.hub.entries.setOverride(bot, entry.id, {
        permissions: { edit: { accounts: { c1: "disallow" } } },
      })
    }
    expect(await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toEqual({
      kind: "refused",
      reason:
        "wiki_edit is not available for bot b1 as ann@acme.test: the user disallowed it for that account",
    })
    expect(s.calls).toEqual([])
    const cleared = await s.hub.entries.setOverride(bot, entry.id, undefined)
    expect(cleared.ok).toBe(true)
    during = async () => {
      s.connections.usableIds.delete("c1")
    }
    expect(await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toEqual({
      kind: "refused",
      reason: "the account it was made as cannot be used now",
    })
    expect(s.calls).toEqual([])
  })

  it("runs nothing when the call was aborted after the user answered", async () => {
    const control = new AbortController()
    const s = setup({
      approvals: {
        async request() {
          control.abort()
          return "allowed-once"
        },
      },
    })
    await s.add()
    await expect(
      s.call("wiki_edit", { account: "ann@acme.test", page: "p" }, { signal: control.signal }),
    ).rejects.toMatchObject({ name: "AbortError" })
    expect(s.calls).toEqual([])
  })
})

describe("deferred approvals", () => {
  const makeDeferred = (
    options: {
      readonly submit?: () => Promise<"pending" | "result" | "throw">
      readonly now?: () => number
      readonly connections?: FakeConnections
    } = {},
  ) => {
    const pending: PendingCall[] = []
    const broker = {
      async submit(call: PendingCall) {
        pending.push(call)
        const kind = await (options.submit?.() ?? Promise.resolve("pending" as const))
        if (kind === "throw") throw new Error("broker failed")
        if (kind === "result") return { kind: "result" as const, result: { text: "done at once" } }
        return { kind: "pending" as const, message: "Waiting for approval." }
      },
    }
    const deferred = setup({
      approval: { kind: "deferred", broker },
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.connections === undefined ? {} : { connections: options.connections }),
    })
    return { ...deferred, pending }
  }

  it("creates a pending record and passes the full call to the broker", async () => {
    const s = makeDeferred({ now: () => 2_000 })
    const entry = await s.add()
    const outcome = await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    expect(outcome).toEqual({ kind: "pending", message: "Waiting for approval." })
    expect(s.pending).toHaveLength(1)
    const call = s.pending[0]
    expect(call).toEqual({
      token: { value: expect.any(String) },
      target: bot,
      entry: {
        id: entry.id,
        source: "catalog",
        connector: "wiki",
        scope: { kind: "global" },
      },
      tool: "edit",
      toolName: "wiki_edit",
      args: { account: "ann@acme.test", page: "p" },
      account: "c1",
      preview: { title: "Edit p at revision 7?", fields: [] },
      snapshot: { page: "p", revision: 7 },
      sessionId: "s1",
      ask: { waitMs: 100, ttlMs: 1_000 },
    })
    const token = call?.token.value
    if (token === undefined) throw new Error("no token")
    expect(s.fixture.pendingCalls.get(token)).toMatchObject({
      token,
      target: { kind: "bot", id: "b1" },
      entryId: entry.id,
      toolName: "wiki_edit",
      args: { account: "ann@acme.test", page: "p" },
      account: "c1",
      waitMs: 100,
      ttlMs: 1_000,
      createdAt: 2_000,
    })
  })

  it("executes only through runApproved with the stored snapshot and deletes the record", async () => {
    const s = makeDeferred()
    await s.add()
    await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    const call = s.pending[0]
    if (call === undefined) throw new Error("no call")
    const result = await s.kind.runApproved({
      token: call.token,
      decision: { kind: "approve", at: 5_000 },
      signal: new AbortController().signal,
    })
    expect(result).toEqual({ kind: "result", result: { text: "edited p" } })
    expect(s.calls).toEqual([
      {
        args: { page: "p" },
        trigger: { kind: "approval", approvedAt: 5_000, snapshot: { page: "p", revision: 7 } },
        snapshot: { page: "p", revision: 7 },
        connection: "c1",
      },
    ])
    expect(s.fixture.pendingCalls.size).toBe(0)
  })

  it("withdraws a pending record only from the kind it belongs to", async () => {
    const s = makeDeferred()
    await s.add()
    await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    await s.call("wiki_edit", { account: "ann@acme.test", page: "q" })
    const first = s.pending[0]
    const second = s.pending[1]
    if (first === undefined || second === undefined) throw new Error("no calls")
    const other = s.hub.registerTargetKind(targetKind({ id: "other", targets: [bot] }))
    await other.withdraw(first.token)
    expect(s.fixture.pendingCalls.has(first.token.value)).toBe(true)
    await s.kind.withdraw({ value: "missing" })
    expect(s.fixture.pendingCalls.size).toBe(2)
    await s.kind.withdraw(first.token)
    expect(s.fixture.pendingCalls.has(first.token.value)).toBe(false)
    expect(s.fixture.pendingCalls.has(second.token.value)).toBe(true)
    expect(
      await s.kind.runApproved({
        token: first.token,
        decision: { kind: "approve", at: 2_000 },
        signal: new AbortController().signal,
      }),
    ).toEqual({ kind: "refused", reason: "the approval token is not known" })
  })

  it("refuses unknown, expired, used and other-kind tokens", async () => {
    let clock = 1_000
    const s = makeDeferred({ now: () => clock })
    await s.add()
    expect(
      await s.kind.runApproved({
        token: { value: "missing" },
        decision: { kind: "approve", at: 1_000 },
        signal: new AbortController().signal,
      }),
    ).toEqual({ kind: "refused", reason: "the approval token is not known" })
    await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    const call = s.pending[0]
    if (call === undefined) throw new Error("no call")
    const other = s.hub.registerTargetKind(targetKind({ id: "other", targets: [bot] }))
    expect(
      await other.runApproved({
        token: call.token,
        decision: { kind: "approve", at: 2_000 },
        signal: new AbortController().signal,
      }),
    ).toEqual({ kind: "refused", reason: "the approval token belongs to another target kind" })
    expect(s.fixture.pendingCalls.has(call.token.value)).toBe(true)
    const stored = s.fixture.pendingCalls.get(call.token.value)
    if (stored === undefined) throw new Error("no stored")
    s.fixture.pendingCalls.set(stored.token, { ...stored, usedAt: 1_500 })
    expect(
      await s.kind.runApproved({
        token: call.token,
        decision: { kind: "approve", at: 2_000 },
        signal: new AbortController().signal,
      }),
    ).toEqual({ kind: "refused", reason: "the approval token was already used" })
    s.fixture.pendingCalls.set(stored.token, stored)
    clock = 5_000
    expect(
      await s.kind.runApproved({
        token: call.token,
        decision: { kind: "approve", at: 5_000 },
        signal: new AbortController().signal,
      }),
    ).toEqual({ kind: "refused", reason: "the approval has expired" })
    expect(s.fixture.pendingCalls.size).toBe(0)
  })

  it("rejects without running and deletes the record", async () => {
    const s = makeDeferred()
    await s.add()
    await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    const call = s.pending[0]
    if (call === undefined) throw new Error("no call")
    expect(
      await s.kind.runApproved({
        token: call.token,
        decision: { kind: "reject", reason: "no" },
        signal: new AbortController().signal,
      }),
    ).toEqual({
      kind: "result",
      result: { text: "no", data: { status: "not-run", reason: "rejected" } },
    })
    expect(s.calls).toEqual([])
    expect(s.fixture.pendingCalls.size).toBe(0)
  })

  it("deletes the record when the broker refuses or fails", async () => {
    const refused = makeDeferred({ submit: async () => "result" })
    await refused.add()
    expect(await refused.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toEqual({
      kind: "result",
      result: { text: "done at once" },
    })
    expect(refused.fixture.pendingCalls.size).toBe(0)
    const failed = makeDeferred({ submit: async () => "throw" })
    await failed.add()
    expect(await failed.call("wiki_edit", { account: "ann@acme.test", page: "p" })).toEqual({
      kind: "refused",
      reason: "wiki_edit could not submit the approval: broker failed",
    })
    expect(failed.fixture.pendingCalls.size).toBe(0)
  })

  it("refuses approval when the entry, permission or account changed", async () => {
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test")],
      usable: ["c1"],
    })
    const s = makeDeferred({ connections })
    const entry = await s.add()
    await s.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    const call = s.pending[0]
    if (call === undefined) throw new Error("no call")
    await s.hub.entries.setOverride(bot, entry.id, {
      permissions: { edit: { accounts: { c1: "disallow" } } },
    })
    expect(
      await s.kind.runApproved({
        token: call.token,
        decision: { kind: "approve", at: 2_000 },
        signal: new AbortController().signal,
      }),
    ).toEqual({
      kind: "refused",
      reason:
        "wiki_edit is not available for bot b1 as ann@acme.test: the user disallowed it for that account",
    })
    const gone = makeDeferred({ connections })
    const goneEntry = await gone.add()
    await gone.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    const goneCall = gone.pending[0]
    if (goneCall === undefined) throw new Error("no call")
    await gone.hub.entries.remove(goneEntry.id)
    expect(
      await gone.kind.runApproved({
        token: goneCall.token,
        decision: { kind: "approve", at: 2_000 },
        signal: new AbortController().signal,
      }),
    ).toEqual({ kind: "refused", reason: "wiki_edit is not available for bot b1 now" })
    const revoked = makeDeferred({ connections })
    await revoked.add()
    await revoked.call("wiki_edit", { account: "ann@acme.test", page: "p" })
    const revokedCall = revoked.pending[0]
    if (revokedCall === undefined) throw new Error("no call")
    connections.usableIds.delete("c1")
    expect(
      await revoked.kind.runApproved({
        token: revokedCall.token,
        decision: { kind: "approve", at: 2_000 },
        signal: new AbortController().signal,
      }),
    ).toEqual({
      kind: "refused",
      reason: "the connector needs an account, and no assigned account can be used now",
    })
  })
})
