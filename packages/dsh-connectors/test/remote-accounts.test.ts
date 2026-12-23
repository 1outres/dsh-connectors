import { describe, expect, it, vi } from "vitest"
import type { ConnectionAccounts, ConnectionsSnapshot } from "../src/contract"
import { createApprovalAsks } from "../src/host/approval-asks"
import { createAccountsHandlers } from "../src/host/remote/accounts"
import { createAsksHandlers } from "../src/host/remote/asks"

const owner = { kind: "owner" }

function fakeAccounts(
  snapshot: ConnectionsSnapshot = { providers: [], connections: [], attempts: [], removals: [] },
) {
  const calls: unknown[][] = []
  const record =
    (name: string, value: unknown) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args])
      return value
    }
  const accounts = {
    snapshot: () => snapshot,
    providers: () => [],
    connections: () => [],
    configureClient: record("configureClient", { id: "google" }),
    forgetClient: record("forgetClient", { id: "google" }),
    authorize: record("authorize", { attemptId: "att-1" }),
    begin: record("begin", { id: "att-1" }),
    submit: record("submit", { id: "att-1" }),
    cancel: record("cancel", { id: "att-1" }),
    attempt: (attemptId: string) => {
      calls.push(["attempt", attemptId])
      return { live: false, attempt: { id: attemptId } }
    },
    connectCredential: record("connectCredential", { connected: false, reason: { en: "no" } }),
    rename: record("rename", { id: "conn-1" }),
    disconnect: record("disconnect", { connectionId: "conn-1", revoked: true }),
    subscribe: vi.fn(() => () => {}),
  } as unknown as ConnectionAccounts
  return { accounts, calls }
}

describe("the accounts Remote", () => {
  it("answers only the owner", async () => {
    const { accounts } = fakeAccounts()
    const handlers = createAccountsHandlers(accounts)
    expect(() => handlers.snapshot({ kind: "guest" })).toThrow(/only the owner/)
    await expect(async () => handlers.rename(undefined, "conn-1", "Work")).rejects.toThrow(
      /only the owner/,
    )
  })

  it("passes checked requests to the accounts of the hub", async () => {
    const { accounts, calls } = fakeAccounts()
    const handlers = createAccountsHandlers(accounts)
    await handlers.authorize(owner, {
      provider: "google",
      services: ["gmail"],
      origin: "https://dsh.example",
    })
    await handlers.begin(owner, { provider: "proton", connectionId: "conn-1" })
    await handlers.submit(owner, "att-1", "login", { values: { email: "me@example.com" } })
    await handlers.connectCredential(owner, {
      provider: "outline",
      services: ["outline"],
      server: "https://wiki.example",
      values: { token: "secret" },
    })
    await handlers.configureClient(owner, "google", {
      clientId: "id",
      clientSecret: { op: "set", value: "s" },
    })
    await handlers.forgetClient(owner, "google")
    await handlers.rename(owner, "conn-1", "Work")
    await handlers.disconnect(owner, "conn-1")
    expect(calls.map((call) => call[0])).toEqual([
      "authorize",
      "begin",
      "submit",
      "connectCredential",
      "configureClient",
      "forgetClient",
      "rename",
      "disconnect",
    ])
  })

  it("refuses unknown fields", async () => {
    const { accounts, calls } = fakeAccounts()
    const handlers = createAccountsHandlers(accounts)
    await expect(async () =>
      handlers.authorize(owner, {
        provider: "google",
        services: ["gmail"],
        origin: "https://dsh.example",
        scopes: ["all"],
      }),
    ).rejects.toThrow(/not valid/)
    await expect(async () =>
      handlers.begin(owner, { provider: "proton", services: ["mail"], connectionId: "c" }),
    ).rejects.toThrow(/not valid/)
    expect(calls).toEqual([])
  })

  it("reads a sign-in once to check it, then on every change", () => {
    const { accounts, calls } = fakeAccounts()
    const read = createAccountsHandlers(accounts).attempt(owner, "att-1")
    expect(read()).toEqual({ live: false, attempt: { id: "att-1" } })
    expect(calls).toEqual([
      ["attempt", "att-1"],
      ["attempt", "att-1"],
    ])
  })

  it("keeps a managed provider failure code in the snapshot", () => {
    const readiness = {
      state: "failed",
      code: "missing-pass",
      reason: "pass is not installed on the Host",
    } as const
    const { accounts } = fakeAccounts({
      providers: [
        {
          id: "proton",
          name: "Proton Mail",
          services: [],
          method: { kind: "managed", readiness },
          development: false,
        },
      ],
      connections: [],
      attempts: [],
      removals: [],
    })
    const handlers = createAccountsHandlers(accounts)
    expect(handlers.snapshot(owner)()).toMatchObject({
      providers: [{ method: { kind: "managed", readiness } }],
    })
  })
})

describe("the approval asks Remote", () => {
  it("lists the open asks for the owner only", () => {
    let next = 0
    const asks = createApprovalAsks({ newId: () => `ask-${++next}` })
    const handlers = createAsksHandlers(asks)
    const close = asks.open({
      toolName: "wiki_edit",
      args: { page: "p" },
      connector: { en: "Wiki" },
      title: "Edit p?",
      fields: [{ label: "Page", value: "p" }],
    })
    expect(() => handlers.snapshot({ kind: "guest" })).toThrow(/only the owner/)
    const read = handlers.snapshot(owner)
    expect(read().asks.map((ask) => [ask.id, ask.title])).toEqual([["ask-1", "Edit p?"]])
    close()
    close()
    expect(read().asks).toEqual([])
  })
})
