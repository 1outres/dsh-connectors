import { describe, expect, it } from "vitest"
import { createConnectionProviders } from "../src/host/accounts/providers"
import { createConnectionTokens } from "../src/host/accounts/tokens"
import { createConnectionVault } from "../src/host/accounts/vault"
import {
  accountsStoreFixture,
  fakeOAuthProvider,
  memoryCredentials,
  oauthRecord,
  responseOf,
} from "./support/accounts"

function tokenFetch(reply: (form: Record<string, string>) => { status: number; body: unknown }) {
  const requests: Record<string, string>[] = []
  const fetch = async (_url: string, init: { body: string; signal: AbortSignal }) => {
    const form = Object.fromEntries(new URLSearchParams(init.body))
    requests.push(form)
    const answer = reply(form)
    return responseOf(answer.status, answer.body)
  }
  return { fetch, requests }
}

async function tokensFixture(options: { expired?: boolean; method?: "client_secret_post" } = {}) {
  const fixture = await accountsStoreFixture()
  const records = memoryCredentials()
  const vault = createConnectionVault(records)
  await vault.writeGrant("conn-1", {
    version: 1,
    refreshToken: "refresh-1",
    scopes: ["mail.read"],
    subject: "u1",
  })
  await vault.writeClientSecret("acme", "s3cret")
  await fixture.store.put(oauthRecord())
  const providers = createConnectionProviders()
  providers.register(fakeOAuthProvider())
  let now = 1_000
  const endpoint = tokenFetch((form) => {
    if (!form.refresh_token?.startsWith("refresh-"))
      return { status: 400, body: { error: "invalid_grant" } }
    return {
      status: 200,
      body: {
        access_token: "access-2",
        expires_in: 3600,
        ...(options.expired === true ? {} : { refresh_token: "refresh-2" }),
      },
    }
  })
  const tokens = createConnectionTokens({
    store: fixture.store,
    vault,
    providers,
    client: async () => ({
      clientId: "id",
      clientSecret: "s3cret",
      tokenEndpointAuthMethod: options.method ?? "client_secret_post",
    }),
    fetch: endpoint.fetch,
    now: () => now,
    deadline: () => new AbortController().signal,
  })
  return {
    ...fixture,
    vault,
    records,
    tokens,
    endpoint,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe("OAuth access tokens", () => {
  it("refreshes an expired access token, sends the client and saves the rotated refresh token", async () => {
    const { tokens, vault, endpoint, close } = await tokensFixture()
    expect(await tokens.accessToken("conn-1")).toBe("access-2")
    expect(endpoint.requests[0]).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "refresh-1",
      client_id: "id",
      client_secret: "s3cret",
    })
    expect((await vault.grant("conn-1")).refreshToken).toBe("refresh-2")
    await close()
  })

  it("keeps an access token in memory until it is about to expire", async () => {
    const { tokens, endpoint, advance, close } = await tokensFixture()
    expect(await tokens.accessToken("conn-1")).toBe("access-2")
    expect(await tokens.accessToken("conn-1")).toBe("access-2")
    expect(endpoint.requests).toHaveLength(1)
    advance(3600 * 1000)
    expect(await tokens.accessToken("conn-1")).toBe("access-2")
    expect(endpoint.requests).toHaveLength(2)
    await close()
  })

  it("refreshes only once when two calls ask at the same time", async () => {
    const { tokens, endpoint, close } = await tokensFixture()
    const [first, second] = await Promise.all([
      tokens.accessToken("conn-1"),
      tokens.accessToken("conn-1"),
    ])
    expect([first, second]).toEqual(["access-2", "access-2"])
    expect(endpoint.requests).toHaveLength(1)
    await close()
  })

  it("refreshes again when the caller asks for a fresh token", async () => {
    const { tokens, endpoint, close } = await tokensFixture()
    await tokens.accessToken("conn-1")
    await tokens.accessToken("conn-1", { refresh: true })
    expect(endpoint.requests).toHaveLength(2)
    await close()
  })

  it("marks the account for another sign-in when the refresh token is refused", async () => {
    const fixture = await tokensFixture()
    await fixture.vault.writeGrant("conn-1", {
      version: 1,
      refreshToken: "old",
      scopes: [],
      subject: "u1",
    })
    await expect(fixture.tokens.accessToken("conn-1")).rejects.toThrow("signed in again")
    expect(fixture.store.get("conn-1")).toMatchObject({
      status: "needs-reauth",
      statusReason: { en: expect.stringContaining("invalid_grant") },
    })
    await fixture.close()
  })

  it("refuses to refresh at another token endpoint than the one it signed in at", async () => {
    const fixture = await tokensFixture()
    await fixture.store.put(
      oauthRecord({
        id: "conn-2",
        authority: { kind: "oauth", issuer: "https://other.test/token", grantedScopes: [] },
      }),
    )
    await fixture.vault.writeGrant("conn-2", {
      version: 1,
      refreshToken: "refresh-1",
      scopes: [],
      subject: "u1",
    })
    await expect(fixture.tokens.accessToken("conn-2")).rejects.toThrow("current token endpoint")
    expect(fixture.store.get("conn-2")?.status).toBe("error")
    await fixture.close()
  })

  it("refuses a non-OAuth connection and a connection that is not active", async () => {
    const fixture = await tokensFixture()
    await fixture.store.put(
      oauthRecord({
        id: "conn-3",
        authority: { kind: "secret" },
        status: "needs-reauth",
        statusReason: { en: "expired" },
      }),
    )
    await expect(fixture.tokens.accessToken("conn-3")).rejects.toThrow("signed in again")
    await expect(fixture.tokens.accessToken("missing")).rejects.toThrow("no longer connected")
    await fixture.close()
  })

  it("remembers an access token, forgets it, and refuses an access", async () => {
    const fixture = await tokensFixture()
    fixture.tokens.remember("conn-1", { accessToken: "remembered", expiresIn: 3600 })
    expect(await fixture.tokens.accessToken("conn-1")).toBe("remembered")
    expect(fixture.endpoint.requests).toHaveLength(0)
    fixture.tokens.forget("conn-1")
    expect(await fixture.tokens.accessToken("conn-1")).toBe("access-2")
    await fixture.tokens.refuse("conn-1", { en: "The server refused the access." })
    expect(fixture.store.get("conn-1")).toMatchObject({
      status: "needs-reauth",
      statusReason: { en: "The server refused the access." },
    })
    await fixture.close()
  })
})
