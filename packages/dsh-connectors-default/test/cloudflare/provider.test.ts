import type { ConnectionProvider } from "@loutres/dsh-connectors/contract"
import { afterEach, describe, expect, it } from "vitest"
import { cloudflareProvider } from "../../src/cloudflare/host/provider"
import {
  ACCOUNT_NAME,
  createFakeCloudflare,
  type FakeCloudflare,
  PERMISSIONS,
  TOKEN,
  TOKEN_ID,
} from "../fakes/fake-cloudflare"
import { botSubject, connectedView, connectionsSetup, OWNER } from "../support/harness"

const opened: FakeCloudflare[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

async function providerSetup() {
  const fake = await createFakeCloudflare()
  await fake.listen()
  opened.push(fake)
  const provider = cloudflareProvider({ baseUrl: fake.url })
  const setup = connectionsSetup({
    providers: [provider as ConnectionProvider],
    connectors: [],
    fetch: async () => {
      throw new Error("no OAuth here")
    },
  })
  const attempt = (token = TOKEN) =>
    setup.panel.connectCredential(OWNER, {
      provider: "cloudflare",
      services: ["cloudflare"],
      server: fake.url,
      values: { "api-token": token },
      plainHttp: true,
      subject: botSubject("b1"),
    })
  return { fake, setup, attempt, provider }
}

describe("connecting a Cloudflare account with an API token", () => {
  it("checks the token and names the account by its token id and account name", async () => {
    const { fake, setup, attempt } = await providerSetup()
    const view = connectedView(await attempt())
    const host = new URL(fake.url).host
    expect(view).toMatchObject({
      provider: "cloudflare",
      method: "credential",
      label: `${ACCOUNT_NAME} (${TOKEN_ID.slice(0, 8)}) (${host})`,
      server: fake.url,
      account: { subject: TOKEN_ID, name: ACCOUNT_NAME },
      status: "active",
    })
    expect(view.account.email).toBeUndefined()
    expect(fake.calls("/user/tokens/verify")).toHaveLength(1)
    expect(fake.calls("/accounts")).toHaveLength(1)
    expect(fake.calls("/zones")).toHaveLength(0)
    const [check] = fake.calls("/user/tokens/verify")
    expect(check?.method).toBe("GET")
    expect(check?.headers.authorization).toBe(`Bearer ${TOKEN}`)
    const [list] = fake.calls("/accounts")
    expect(list?.query).toEqual({ page: "1", per_page: "50" })
    expect(JSON.stringify([setup.panel.snapshot(), setup.log])).not.toContain(TOKEN)
  })

  it("accepts a token in the old 40-character format", async () => {
    const { fake, attempt } = await providerSetup()
    const old = "z".repeat(40)
    fake.tokens.set(old, {
      id: TOKEN_ID,
      value: old,
      status: "active",
      permissions: new Set(PERMISSIONS),
    })
    const view = connectedView(await attempt(old))
    expect(view.account.subject).toBe(TOKEN_ID)
  })

  it("says the token was not accepted and names user API tokens", async () => {
    const { setup, attempt } = await providerSetup()
    const result = await attempt("cfut_not-a-real-token")
    expect(result.connected).toBe(false)
    if (result.connected) throw new Error("the token must be refused")
    expect(result.reason?.en).toContain("user API token")
    expect(result.reason?.ja).toContain("ユーザ API トークン")
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("names Account Settings Read when the account list is forbidden", async () => {
    const { fake, setup, attempt } = await providerSetup()
    fake.tokens.get(TOKEN)?.permissions.delete("Account Settings Read")
    const result = await attempt()
    expect(result.connected).toBe(false)
    if (result.connected) throw new Error("the token must be refused")
    expect(result.reason?.en).toContain("Account Settings Read")
    expect(result.reason?.ja).toContain("Account Settings Read")
    expect(fake.calls("/zones")).toHaveLength(0)
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("names Account Settings Read when the account list is empty", async () => {
    const { fake, setup, attempt } = await providerSetup()
    fake.accounts.clear()
    const result = await attempt()
    expect(result.connected).toBe(false)
    if (result.connected) throw new Error("the token must be refused")
    expect(result.reason?.en).toContain("Account Settings Read")
    expect(result.reason?.ja).toContain("Account Settings Read")
    expect(fake.calls("/zones")).toHaveLength(0)
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("refuses an expired token and does not list accounts", async () => {
    const { fake, attempt } = await providerSetup()
    const token = fake.tokens.get(TOKEN)
    if (token === undefined) throw new Error("no token")
    token.status = "expired"
    const result = await attempt()
    expect(result.connected).toBe(false)
    if (result.connected) throw new Error("the token must be refused")
    expect(result.reason?.en).toContain("expired")
    expect(fake.calls("/accounts")).toHaveLength(0)
  })

  it("puts the account names and the token id prefix in the label", async () => {
    const { fake, attempt } = await providerSetup()
    for (const name of ["Second Account", "Third Account", "Fourth Account"]) {
      fake.addAccount({ id: fake.hexId(), name, type: "standard" })
    }
    const view = connectedView(await attempt())
    const host = new URL(fake.url).host
    expect(view.account.name).toBe(`${ACCOUNT_NAME}, Second Account, Third Account +1`)
    expect(view.label).toBe(
      `${ACCOUNT_NAME}, Second Account, Third Account +1 (${TOKEN_ID.slice(0, 8)}) (${host})`,
    )
  })

  it("declares a fixed server and one unconstrained secret field", async () => {
    const { provider } = await providerSetup()
    expect(provider.server).toEqual({ kind: "fixed", url: expect.any(String) as string })
    expect(provider.fields).toHaveLength(1)
    expect(provider.fields[0]).toMatchObject({ key: "api-token", kind: "secret", maxLength: 256 })
    expect(provider.fields[0]?.pattern).toBeUndefined()
    expect(provider.http).toEqual({
      secret: "api-token",
      authorization: { kind: "bearer" },
      rejected: [401],
    })
  })
})
