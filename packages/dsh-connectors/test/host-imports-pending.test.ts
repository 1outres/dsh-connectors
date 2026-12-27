import { describe, expect, it } from "vitest"
import {
  connectorTools,
  defineConnector,
  type ImportedPendingCall,
  MAX_ASK_TTL_MS,
  type PendingCallImportResult,
} from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import { connectionInfo, fakeConnections } from "./support/connections"
import { emptyValues, hubFixture, target, targetKind } from "./support/hub"

interface Executed {
  readonly args: unknown
  readonly trigger: unknown
  readonly connection?: string
}

const refusal = (result: PendingCallImportResult): string => {
  if (result.ok) throw new Error("the import was expected to be refused")
  return result.reason.en
}

const setup = async () => {
  const calls: Executed[] = []
  const connections = fakeConnections({
    infos: [connectionInfo("c1", "ann@acme.test"), connectionInfo("c2", "bob@acme.test")],
    usable: ["c1", "c2"],
  })
  const clock = { now: 10_000 }
  const fixture = hubFixture({ now: () => clock.now, connections: connections.gateway })
  const tools = connectorTools<unknown, undefined>()
  const definition = defineConnector({
    id: "wiki",
    name: { en: "Wiki" },
    description: { en: "A wiki." },
    icon: { kind: "builtin", name: "book" },
    accounts: { kind: "oauth", provider: "acme", scopes: ["wiki"] },
    tools: [
      tools.tool({
        name: "edit",
        description: "Edit a page.",
        parameters: { page: { type: "string", required: true } },
        permission: { default: "allow" },
        ask: { waitMs: 100, ttlMs: 5_000 },
        snapshot: async (args) => ({ page: args.page, revision: 7 }),
        preview: (args) => ({ title: `Edit ${args.page}?`, fields: [] }),
        execute: async (args, run) => {
          calls.push({
            args,
            trigger: run.trigger,
            ...(run.connection === undefined ? {} : { connection: run.connection.info.id }),
          })
          return { text: `edited ${args.page}` }
        },
      }),
    ],
  })
  const plainDefinition = defineConnector({
    id: "plain",
    name: { en: "Plain" },
    description: { en: "A plain connector." },
    icon: { kind: "builtin", name: "book" },
    tools: [
      tools.tool({
        name: "edit",
        description: "Edit.",
        parameters: {},
        permission: { default: "allow" },
        preview: () => ({ title: "Edit", fields: [] }),
        execute: async () => ({ text: "edited" }),
      }),
    ],
  })
  fixture.hub.registerSource(catalogSource)
  const removeConnector = fixture.hub.registerConnector(definition)
  fixture.hub.registerConnector(plainDefinition)
  const place = target("w1", "workspace")
  const other = target("w2", "workspace")
  const kind = fixture.hub.registerTargetKind(
    targetKind({
      id: "workspace",
      targets: [place, other],
      approval: {
        kind: "deferred",
        broker: { submit: async () => ({ kind: "pending", message: "Waiting." }) },
      },
      sessionClasses: [
        { id: "main", label: { en: "Main" }, within: ["working"] },
        { id: "working", label: { en: "Working" } },
      ],
    }),
  )
  const inline = fixture.hub.registerTargetKind(
    targetKind({ id: "inline", targets: [target("i1", "inline")] }),
  )
  const added = await fixture.hub.entries.add({
    source: { id: "catalog", input: { connector: "wiki" } },
    scope: { kind: "target", target: place },
    base: emptyValues({ accounts: ["c1", "c2"] }),
  })
  if (!added.ok) throw new Error(JSON.stringify(added.refusal))
  const plainAdded = await fixture.hub.entries.add({
    source: { id: "catalog", input: { connector: "plain" } },
    scope: { kind: "target", target: place },
    base: emptyValues(),
  })
  if (!plainAdded.ok) throw new Error(JSON.stringify(plainAdded.refusal))
  const imported = (over: Partial<ImportedPendingCall> = {}): ImportedPendingCall => ({
    target: place,
    entryId: added.entry.id,
    toolName: "wiki_edit",
    args: { account: "ann@acme.test", page: "p" },
    account: "c1",
    preview: { title: "Edit p?", fields: [] },
    snapshot: { page: "p", revision: 7 },
    sessionId: "s1",
    sessionClass: "main",
    createdAt: 9_000,
    ttlMs: 5_000,
    ...over,
  })
  return {
    fixture,
    connections,
    clock,
    calls,
    kind,
    inline,
    place,
    other,
    entryId: added.entry.id,
    plainEntryId: plainAdded.entry.id,
    removeConnector,
    imported,
  }
}

const signal = () => new AbortController().signal

describe("imports.pendingCall", () => {
  it("stores an imported pending call and runs its token through runApproved", async () => {
    const s = await setup()
    const result = await s.fixture.hub.imports.pendingCall(s.imported())
    if (!result.ok) throw new Error(JSON.stringify(result.reason))
    const token = result.token.value
    expect(s.fixture.pendingCalls.get(token)).toEqual({
      token,
      target: { kind: s.place.kind, id: s.place.id },
      entryId: s.entryId,
      toolName: "wiki_edit",
      args: { account: "ann@acme.test", page: "p" },
      account: "c1",
      preview: { title: "Edit p?", fields: [] },
      snapshot: { page: "p", revision: 7 },
      sessionId: "s1",
      sessionClass: "main",
      waitMs: 100,
      ttlMs: 5_000,
      createdAt: 9_000,
    })
    const outcome = await s.kind.runApproved({
      token: result.token,
      decision: { kind: "approve", at: 12_000 },
      signal: signal(),
    })
    expect(outcome).toEqual({ kind: "result", result: { text: "edited p" } })
    expect(s.calls).toEqual([
      {
        args: { page: "p" },
        trigger: { kind: "approval", approvedAt: 12_000, snapshot: { page: "p", revision: 7 } },
        connection: "c1",
      },
    ])
    expect(s.fixture.pendingCalls.size).toBe(0)
  })

  it("keeps the time of an approval that happened before the import", async () => {
    const s = await setup()
    const result = await s.fixture.hub.imports.pendingCall(s.imported({ approvedAt: 9_500 }))
    if (!result.ok) throw new Error(JSON.stringify(result.reason))
    expect(s.fixture.pendingCalls.get(result.token.value)?.approvedAt).toBe(9_500)
    const outcome = await s.kind.runApproved({
      token: result.token,
      decision: { kind: "approve", at: 12_000 },
      signal: signal(),
    })
    expect(outcome).toEqual({ kind: "result", result: { text: "edited p" } })
    expect(s.calls).toEqual([
      {
        args: { page: "p" },
        trigger: { kind: "approval", approvedAt: 9_500, snapshot: { page: "p", revision: 7 } },
        connection: "c1",
      },
    ])
  })

  it("refuses a token of another target kind and keeps the record", async () => {
    const s = await setup()
    const result = await s.fixture.hub.imports.pendingCall(s.imported())
    if (!result.ok) throw new Error(JSON.stringify(result.reason))
    const other = s.fixture.hub.registerTargetKind(
      targetKind({
        id: "other",
        approval: {
          kind: "deferred",
          broker: { submit: async () => ({ kind: "pending", message: "Waiting." }) },
        },
      }),
    )
    expect(
      await other.runApproved({
        token: result.token,
        decision: { kind: "approve", at: 12_000 },
        signal: signal(),
      }),
    ).toEqual({ kind: "refused", reason: "the approval token belongs to another target kind" })
    expect(s.fixture.pendingCalls.has(result.token.value)).toBe(true)
  })

  it("withdraws an imported record only from its own target kind", async () => {
    const s = await setup()
    const result = await s.fixture.hub.imports.pendingCall(s.imported())
    if (!result.ok) throw new Error(JSON.stringify(result.reason))
    const other = s.fixture.hub.registerTargetKind(
      targetKind({
        id: "other",
        approval: {
          kind: "deferred",
          broker: { submit: async () => ({ kind: "pending", message: "Waiting." }) },
        },
      }),
    )
    await other.withdraw(result.token)
    expect(s.fixture.pendingCalls.has(result.token.value)).toBe(true)
    await s.kind.withdraw(result.token)
    expect(s.fixture.pendingCalls.has(result.token.value)).toBe(false)
    expect(
      await s.kind.runApproved({
        token: result.token,
        decision: { kind: "approve", at: 12_000 },
        signal: signal(),
      }),
    ).toEqual({ kind: "refused", reason: "the approval token is not known" })
  })

  it("refuses an unknown target kind and a kind without deferred approvals", async () => {
    const s = await setup()
    expect(
      refusal(
        await s.fixture.hub.imports.pendingCall(
          s.imported({ target: { kind: "missing", id: "w1" } }),
        ),
      ),
    ).toBe('target kind "missing" is not registered')
    expect(
      refusal(
        await s.fixture.hub.imports.pendingCall(s.imported({ target: target("i1", "inline") })),
      ),
    ).toBe('target kind "inline" does not use deferred approvals')
    expect(s.fixture.pendingCalls.size).toBe(0)
  })

  it("refuses an unlisted target, an unknown entry and an entry hidden from the target", async () => {
    const s = await setup()
    expect(
      refusal(
        await s.fixture.hub.imports.pendingCall(s.imported({ target: target("w9", "workspace") })),
      ),
    ).toBe('target "workspace/w9" is not listed')
    expect(
      refusal(await s.fixture.hub.imports.pendingCall(s.imported({ entryId: "missing" }))),
    ).toBe('the entry "missing" is not known')
    expect(refusal(await s.fixture.hub.imports.pendingCall(s.imported({ target: s.other })))).toBe(
      `the entry "${s.entryId}" is not visible to target "workspace/w2"`,
    )
    expect(s.fixture.pendingCalls.size).toBe(0)
  })

  it("refuses an entry without a current definition and a missing tool", async () => {
    const missingTool = await setup()
    expect(
      refusal(
        await missingTool.fixture.hub.imports.pendingCall(
          missingTool.imported({ toolName: "wiki_missing" }),
        ),
      ),
    ).toBe(`the entry "${missingTool.entryId}" has no tool "wiki_missing"`)
    const noDefinition = await setup()
    noDefinition.removeConnector()
    expect(
      refusal(await noDefinition.fixture.hub.imports.pendingCall(noDefinition.imported())),
    ).toBe(`the entry "${noDefinition.entryId}" has no current definition`)
    expect(noDefinition.fixture.pendingCalls.size).toBe(0)
  })

  it("counts only the effective accounts of the entry in the target", async () => {
    const s = await setup()
    expect(
      refusal(await s.fixture.hub.imports.pendingCall(s.imported({ account: undefined }))),
    ).toBe(`the entry "${s.entryId}" needs an account, and the imported call names none`)
    expect(
      refusal(
        await s.fixture.hub.imports.pendingCall(
          s.imported({ entryId: s.plainEntryId, toolName: "plain_edit", account: "c1" }),
        ),
      ),
    ).toBe(`the entry "${s.plainEntryId}" has no accounts, and the imported call names "c1"`)
    expect(refusal(await s.fixture.hub.imports.pendingCall(s.imported({ account: "c3" })))).toBe(
      `the account "c3" is not assigned to the entry "${s.entryId}" in "workspace/w1"`,
    )
    const changed = await s.fixture.hub.entries.setOverride(s.place, s.entryId, {
      accounts: ["c2"],
    })
    expect(changed.ok).toBe(true)
    expect(refusal(await s.fixture.hub.imports.pendingCall(s.imported({ account: "c1" })))).toBe(
      `the account "c1" is not assigned to the entry "${s.entryId}" in "workspace/w1"`,
    )
    await expect(
      s.fixture.hub.imports.pendingCall(s.imported({ account: "c2" })),
    ).resolves.toMatchObject({ ok: true })
  })

  it("refuses a session class the target kind does not know", async () => {
    const s = await setup()
    expect(
      refusal(await s.fixture.hub.imports.pendingCall(s.imported({ sessionClass: "missing" }))),
    ).toBe('target kind "workspace" has no session class "missing"')
    await expect(
      s.fixture.hub.imports.pendingCall(s.imported({ sessionClass: "working" })),
    ).resolves.toMatchObject({ ok: true })
  })

  it("refuses a lifetime outside the ask limits and one that already expired", async () => {
    const s = await setup()
    expect(refusal(await s.fixture.hub.imports.pendingCall(s.imported({ ttlMs: 0 })))).toBe(
      `ttlMs must be an integer from 1 to ${MAX_ASK_TTL_MS}`,
    )
    expect(
      refusal(await s.fixture.hub.imports.pendingCall(s.imported({ ttlMs: MAX_ASK_TTL_MS + 1 }))),
    ).toBe(`ttlMs must be an integer from 1 to ${MAX_ASK_TTL_MS}`)
    expect(refusal(await s.fixture.hub.imports.pendingCall(s.imported({ ttlMs: 0.5 })))).toBe(
      `ttlMs must be an integer from 1 to ${MAX_ASK_TTL_MS}`,
    )
    s.clock.now = 14_000
    expect(await s.fixture.hub.imports.pendingCall(s.imported())).toMatchObject({
      ok: false,
      reason: { en: "the approval has expired" },
    })
    expect(s.fixture.pendingCalls.size).toBe(0)
  })

  it("refuses malformed times, preview and arguments before storing anything", async () => {
    const s = await setup()
    expect(refusal(await s.fixture.hub.imports.pendingCall(s.imported({ createdAt: -1 })))).toBe(
      "createdAt must be a non-negative whole number",
    )
    expect(refusal(await s.fixture.hub.imports.pendingCall(s.imported({ approvedAt: -1 })))).toBe(
      "approvedAt must be a non-negative whole number",
    )
    expect(
      refusal(await s.fixture.hub.imports.pendingCall(s.imported({ approvedAt: 8_000 }))),
    ).toBe("approvedAt cannot be before createdAt")
    expect(
      refusal(await s.fixture.hub.imports.pendingCall(s.imported({ approvedAt: 11_000 }))),
    ).toBe("approvedAt cannot be later than now")
    expect(
      refusal(
        await s.fixture.hub.imports.pendingCall(
          s.imported({ preview: { title: " ", fields: [] } }),
        ),
      ),
    ).toBe("the preview has no title")
    expect(
      refusal(
        await s.fixture.hub.imports.pendingCall(s.imported({ args: { page: undefined } as never })),
      ),
    ).toBe("the arguments of the call must be JSON")
    expect(s.fixture.pendingCalls.size).toBe(0)
  })
})
