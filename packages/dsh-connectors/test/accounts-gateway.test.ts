import { describe, expect, it } from "vitest"
import type { ConnectorAccountRule } from "../src/contract"
import { createConnectionGateway } from "../src/host/accounts/gateway"
import { connectionInfo } from "../src/host/accounts/store"
import type { SecretBytes } from "../src/shared/secret-bytes"
import {
  accountsRuntimeFixture,
  accountsStoreFixture,
  fakeSecretProvider,
  oauthRecord,
} from "./support/accounts"
import { connector } from "./support/hub"

const MAIL: ConnectorAccountRule = { kind: "oauth", provider: "acme", scopes: ["mail.read"] }
const OPENID: ConnectorAccountRule = { kind: "oauth", provider: "acme", scopes: ["openid"] }

async function gatewaySetup() {
  const fixture = await accountsStoreFixture()
  await fixture.store.put(oauthRecord({ id: "conn-1" }))
  await fixture.store.put(
    oauthRecord({
      id: "conn-2",
      authority: { kind: "oauth", issuer: "https://as.test/token", grantedScopes: ["openid"] },
    }),
  )
  await fixture.store.put(oauthRecord({ id: "conn-3", status: "needs-reauth" }))
  await fixture.store.put(
    oauthRecord({
      id: "conn-4",
      provider: "other",
      authority: { kind: "oauth", issuer: "https://as.test/token", grantedScopes: ["mail.read"] },
    }),
  )
  await fixture.store.put(
    oauthRecord({
      id: "conn-5",
      provider: "notes",
      account: { subject: "t1:u1" },
      authority: { kind: "credential", server: "https://notes.test", parameters: {} },
    }),
  )
  await fixture.store.put(
    oauthRecord({
      id: "conn-6",
      provider: "proton",
      account: { subject: "user-ann", email: "ann@proton.test" },
      authority: { kind: "managed", reference: { bridgeUserId: "b1" } },
    }),
  )
  await fixture.store.put(
    oauthRecord({
      id: "conn-7",
      provider: "mcp-demo",
      account: { subject: "conn-7", name: "work" },
      authority: { kind: "secret" },
    }),
  )
  const opened: string[] = []
  const released: string[] = []
  const gateway = createConnectionGateway({
    store: fixture.store,
    open: async (connectionId, signal) => {
      opened.push(connectionId)
      if (signal?.aborted === true) throw new Error("stopped")
      const record = fixture.store.get(connectionId)
      if (record === undefined) throw new Error("no such account")
      if (record.status !== "active") throw new Error("the account is not active")
      return {
        connection: { info: connectionInfo(record), access: { id: connectionId } },
        release: async () => {
          released.push(connectionId)
        },
      }
    },
  })
  return { ...fixture, gateway, opened, released, close: fixture.close }
}

describe("the connection gateway", () => {
  it("reads the info of one connection", async () => {
    const s = await gatewaySetup()
    expect(s.gateway.info("conn-1")).toEqual(connectionInfo(s.store.get("conn-1") ?? oauthRecord()))
    expect(s.gateway.info("missing")).toBeUndefined()
    await s.close()
  })

  it("keeps only the active connections of the rule's provider that have its scopes", async () => {
    const s = await gatewaySetup()
    expect(
      s.gateway.usable(MAIL, ["conn-2", "conn-1", "conn-3", "conn-4", "conn-5", "missing"]),
    ).toEqual(["conn-1"])
    expect(s.gateway.usable(OPENID, ["conn-2", "conn-1"])).toEqual(["conn-2"])
    expect(
      s.gateway.usable({ kind: "credential", provider: "notes" }, ["conn-5", "conn-1", "conn-5"]),
    ).toEqual(["conn-5", "conn-5"])
    expect(s.gateway.usable({ kind: "managed", provider: "proton" }, ["conn-6", "conn-5"])).toEqual(
      ["conn-6"],
    )
    expect(s.gateway.usable({ kind: "secret", provider: "mcp-demo" }, ["conn-7"])).toEqual([
      "conn-7",
    ])
    await s.close()
  })

  it("opens a matching connection and releases it", async () => {
    const s = await gatewaySetup()
    const signal = new AbortController().signal
    const opened = await s.gateway.open("conn-1", MAIL, signal)
    if (!opened.ok) throw new Error(opened.reason.en)
    expect(opened.connection.info.id).toBe("conn-1")
    expect((opened.connection.access as { id: string }).id).toBe("conn-1")
    expect(s.opened).toEqual(["conn-1"])
    await opened.release()
    expect(s.released).toEqual(["conn-1"])
    await s.close()
  })

  it("refuses an unknown connection, another provider or kind, or missing scopes without opening", async () => {
    const s = await gatewaySetup()
    const signal = new AbortController().signal
    const unknown = await s.gateway.open("missing", MAIL, signal)
    expect(unknown.ok).toBe(false)
    const other = await s.gateway.open("conn-4", MAIL, signal)
    expect(other).toMatchObject({ ok: false, reason: { en: expect.stringContaining("provider") } })
    const kind = await s.gateway.open("conn-1", { kind: "managed", provider: "acme" }, signal)
    expect(kind).toMatchObject({
      ok: false,
      reason: { en: expect.stringContaining("not a managed") },
    })
    const scopes = await s.gateway.open("conn-2", MAIL, signal)
    expect(scopes).toMatchObject({
      ok: false,
      reason: { en: "the account has not granted the scopes this connector needs" },
    })
    expect(s.opened).toEqual([])
    await s.close()
  })

  it("turns a refusal while opening into a reason instead of throwing", async () => {
    const s = await gatewaySetup()
    const opened = await s.gateway.open("conn-3", MAIL, new AbortController().signal)
    expect(opened).toEqual({ ok: false, reason: { en: "the account is not active" } })
    expect(s.opened).toEqual(["conn-3"])
    await s.close()
  })

  it("notifies its subscribers when the connections change", async () => {
    const s = await gatewaySetup()
    let calls = 0
    const off = s.gateway.subscribe(() => {
      calls++
    })
    await s.store.put(oauthRecord({ id: "conn-8" }))
    expect(calls).toBe(1)
    off()
    await s.store.setStatus("conn-8", "needs-reauth")
    expect(calls).toBe(1)
    await s.close()
  })
})

describe("the connection gateway over real accounts", () => {
  it("opens and releases a secret connection through the accounts runtime", async () => {
    const fixture = await accountsRuntimeFixture({
      connectors: [connector("demo", { accounts: { kind: "secret", provider: "mcp-demo" } })],
    })
    fixture.runtime.providers.register(
      fakeSecretProvider({
        services: ["demo"],
        open: ({ values }) => ({ values }),
      }),
    )
    const result = await fixture.runtime.accounts.connectCredential({
      provider: "mcp-demo",
      services: ["demo"],
      values: { TOKEN: "abc", TEAM: "one" },
      label: "work",
    })
    if (!result.connected) throw new Error(result.reason.en)
    const rule = { kind: "secret", provider: "mcp-demo" } as const
    expect(fixture.runtime.gateway.usable(rule, [result.view.id, "missing"])).toEqual([
      result.view.id,
    ])
    const opened = await fixture.runtime.gateway.open(
      result.view.id,
      rule,
      new AbortController().signal,
    )
    if (!opened.ok) throw new Error(opened.reason.en)
    const access = opened.connection.access as { values: Readonly<Record<string, SecretBytes>> }
    expect(Object.keys(access.values)).toEqual(["TOKEN", "TEAM"])
    expect(access.values.TOKEN?.length).toBe(3)
    await opened.release()
    expect(Object.values(access.values).every((value) => value.spent)).toBe(true)
    await fixture.close()
  })
})
