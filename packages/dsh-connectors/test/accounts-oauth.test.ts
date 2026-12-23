import { btoa } from "node:buffer"
import { describe, expect, it } from "vitest"
import type { OAuthConnectionProvider } from "../src/contract"
import { CONNECTION_CALLBACK_PATH, type OAuthClientAuthMethod } from "../src/contract"
import { createOAuthClients } from "../src/host/accounts/clients"
import { createSignInCompletion } from "../src/host/accounts/complete-signin"
import type { OAuthFetch } from "../src/host/accounts/oauth"
import { createOAuthSignIn } from "../src/host/accounts/oauth-signin"
import { createConnectionProviders } from "../src/host/accounts/providers"
import { createConnectionServices } from "../src/host/accounts/services"
import { createConnectionTokens } from "../src/host/accounts/tokens"
import { clientKey, createConnectionVault } from "../src/host/accounts/vault"
import {
  accountsStoreFixture,
  fakeOAuthProvider,
  memoryCredentials,
  testClock,
} from "./support/accounts"
import { connector } from "./support/hub"

const ORIGIN = "https://dsh.example"
const REDIRECT_URI = `${ORIGIN}${CONNECTION_CALLBACK_PATH}`
const CLIENT_SECRET = "s3cret"

interface TokenRequest {
  readonly url: string
  readonly form: Readonly<Record<string, string>>
  readonly headers: Readonly<Record<string, string>>
}

function fakeTokenEndpoint(method: OAuthClientAuthMethod = "client_secret_post") {
  const requests: TokenRequest[] = []
  const codes = new Map<string, string>()
  let issued = 0
  const reply = (status: number, body: unknown) => ({
    status,
    text: async () => JSON.stringify(body),
  })
  const authorized = (
    form: Readonly<Record<string, string>>,
    headers: Readonly<Record<string, string>>,
  ) => {
    switch (method) {
      case "none":
        return form.client_secret === undefined && headers.authorization === undefined
      case "client_secret_post":
        return form.client_secret === CLIENT_SECRET
      case "client_secret_basic":
        return headers.authorization === `Basic ${btoa(`id:${CLIENT_SECRET}`)}`
    }
  }
  const fetch: OAuthFetch = async (url, init) => {
    const form = Object.fromEntries(new URLSearchParams(init.body))
    requests.push({ url, form, headers: init.headers })
    if (url.endsWith("/revoke")) return reply(200, {})
    if (!authorized(form, init.headers)) return reply(401, { error: "invalid_client" })
    if (form.grant_type === "authorization_code") {
      const scope = codes.get(form.code ?? "")
      if (scope === undefined) return reply(400, { error: "invalid_grant" })
      codes.delete(form.code ?? "")
      issued++
      return reply(200, {
        access_token: `access-${issued}`,
        expires_in: 3600,
        refresh_token: `refresh-${issued}`,
        scope,
      })
    }
    if (!form.refresh_token?.startsWith("refresh-")) return reply(400, { error: "invalid_grant" })
    issued++
    return reply(200, { access_token: `access-${issued}`, expires_in: 3600 })
  }
  return { fetch, requests, codes }
}

interface SetupOptions {
  readonly method?: OAuthClientAuthMethod
  readonly registered?: boolean
  readonly named?: boolean
  readonly connectors?: string[]
  readonly tokenParameters?: Readonly<Record<string, string>>
}

const registrations: string[] = []

async function setup(options: SetupOptions = {}) {
  const method = options.method ?? "client_secret_post"
  const fixture = await accountsStoreFixture()
  const clock = testClock()
  const credentials = memoryCredentials()
  const vault = createConnectionVault(credentials)
  const providers = createConnectionProviders()
  const connectors = [
    connector("inbox", {
      accounts: { kind: "oauth", provider: "acme", scopes: ["mail.read"] },
    }),
  ]
  if (options.connectors?.includes("calendar")) {
    connectors.push(
      connector("calendar", {
        accounts: { kind: "oauth", provider: "acme", scopes: ["cal.read"] },
      }),
    )
  }
  const services = createConnectionServices({ list: () => connectors }, providers)
  const clients = createOAuthClients({
    store: fixture.store,
    vault,
    providers,
    warn: () => {},
  })
  const endpoint = fakeTokenEndpoint(method)
  const clientRule = options.registered
    ? ({
        kind: "registered",
        async register(request: { readonly redirectUri: string }) {
          registrations.push(request.redirectUri)
          return {
            clientId: "id",
            ...(method === "none" ? {} : { clientSecret: CLIENT_SECRET }),
            tokenEndpointAuthMethod: method,
          }
        },
      } as const)
    : ({ kind: "configured" } as const)
  const provider = fakeOAuthProvider({
    ...(options.named === true
      ? { identity: "named", identify: undefined }
      : {
          identify: async () => ({
            subject: "u1",
            email: "ann@acme.test",
            name: "Ann",
          }),
        }),
    client: clientRule,
    oauth: {
      authorizationEndpoint: "https://as.test/authorize",
      tokenEndpoint: "https://as.test/token",
      revocationEndpoint: "https://as.test/revoke",
      identityScopes: ["openid"],
      ...(options.tokenParameters === undefined
        ? {}
        : { tokenParameters: options.tokenParameters }),
    },
  }) as OAuthConnectionProvider
  providers.register(provider)
  const tokens = createConnectionTokens({
    store: fixture.store,
    vault,
    providers,
    client: (id) => clients.credentials(id),
    fetch: endpoint.fetch,
    now: clock.now,
    deadline: () => new AbortController().signal,
  })
  let connectionIds = 0
  let attemptIds = 0
  let secrets = 0
  const complete = createSignInCompletion({
    store: fixture.store,
    newConnectionId: () => `conn-${++connectionIds}`,
    now: clock.now,
  })
  const signIn = createOAuthSignIn({
    providers,
    services,
    store: fixture.store,
    complete,
    vault,
    tokens,
    clients,
    client: (id) => clients.credentials(id),
    fetch: endpoint.fetch,
    secret: () => `secret-${++secrets}`,
    challenge: (verifier) => `challenge-of-${verifier}`,
    newAttemptId: () => `att-${++attemptIds}`,
    now: clock.now,
    later: clock.later,
    deadline: () => new AbortController().signal,
  })
  if (options.registered !== true) {
    await clients.configure("acme", {
      clientId: "id",
      clientSecret: { op: "set", value: CLIENT_SECRET },
    })
  }
  const authorize = (request: Record<string, unknown> = {}) =>
    signIn.start({
      provider: "acme",
      services: ["inbox"],
      origin: ORIGIN,
      label: "Work",
      ...request,
    })
  const connect = async (request: Record<string, unknown> = {}, scope = "openid mail.read") => {
    const authorization = await authorize(request)
    const url = new URL(authorization.url)
    const code = `code-${endpoint.codes.size + 1}`
    endpoint.codes.set(code, scope)
    const outcome = await signIn.callback(
      new URLSearchParams({ state: url.searchParams.get("state") ?? "", code }),
    )
    if (!outcome.ok) throw new Error(outcome.reason)
    return { authorization, url, record: outcome.connection }
  }
  return {
    ...fixture,
    clock,
    credentials,
    vault,
    providers,
    connectors,
    services,
    clients,
    provider,
    endpoint,
    tokens,
    signIn,
    authorize,
    connect,
    close: fixture.close,
  }
}

describe("OAuth sign-in", () => {
  it("starts with PKCE, state, the service scopes and the callback path", async () => {
    const s = await setup()
    const authorization = await s.authorize()
    const url = new URL(authorization.url)
    expect(authorization.redirectUri).toBe(REDIRECT_URI)
    expect(authorization.url.startsWith("https://as.test/authorize?")).toBe(true)
    expect(url.searchParams.get("response_type")).toBe("code")
    expect(url.searchParams.get("client_id")).toBe("id")
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI)
    expect(url.searchParams.get("scope")?.split(" ")).toEqual(["openid", "mail.read"])
    expect(url.searchParams.get("state")).toBe("secret-1")
    expect(url.searchParams.get("code_challenge")).toBe("challenge-of-secret-2")
    expect(url.searchParams.get("code_challenge_method")).toBe("S256")
    await s.close()
  })

  it("exchanges the code, identifies the account, and stores the grant apart from the record", async () => {
    const s = await setup()
    const { record } = await s.connect()
    expect(s.endpoint.requests[0]).toMatchObject({
      form: {
        grant_type: "authorization_code",
        code: "code-1",
        code_verifier: "secret-2",
        redirect_uri: REDIRECT_URI,
        client_id: "id",
        client_secret: CLIENT_SECRET,
      },
    })
    expect(record).toMatchObject({
      id: "conn-1",
      provider: "acme",
      label: "Work",
      account: { subject: "u1", email: "ann@acme.test", name: "Ann" },
      authority: {
        kind: "oauth",
        issuer: "https://as.test/token",
        grantedScopes: ["openid", "mail.read"],
      },
      status: "active",
      services: ["inbox"],
    })
    expect(s.store.get("conn-1")).toEqual(record)
    expect(await s.vault.grant("conn-1")).toEqual({
      version: 1,
      refreshToken: "refresh-1",
      scopes: ["openid", "mail.read"],
      subject: "u1",
      email: "ann@acme.test",
    })
    expect(s.credentials.records.get(clientKey("acme"))).toBeDefined()
    await s.close()
  })

  it("keeps the signed-in account out of the provider's view when it is not granted the service", async () => {
    const s = await setup()
    await expect(s.connect({}, "openid")).rejects.toThrow("not granted")
    expect(s.store.list()).toEqual([])
    expect(s.credentials.records.has("connector-hub/connection-conn-1")).toBe(false)
    await s.close()
  })

  it("refuses an unknown state and an error answer from the provider", async () => {
    const s = await setup()
    const unknown = await s.signIn.callback(new URLSearchParams({ state: "nope", code: "c" }))
    expect(unknown).toMatchObject({ ok: false, status: 400 })
    const authorization = await s.authorize()
    const state = new URL(authorization.url).searchParams.get("state") ?? ""
    const denied = await s.signIn.callback(new URLSearchParams({ state, error: "access_denied" }))
    expect(denied).toMatchObject({ ok: false, status: 400 })
    expect(denied.ok ? "" : denied.reason).toContain("access_denied")
    const missing = await s.signIn.callback(new URLSearchParams({ state: "gone", code: "c" }))
    expect(missing).toMatchObject({ ok: false })
    await s.close()
  })

  it("names an account whose provider names its accounts and keeps its id on sign-in again", async () => {
    const s = await setup({ named: true })
    const first = await s.connect()
    expect(first.record.label).toBe("Work")
    expect(first.record.account).toEqual({ subject: "conn-1", name: "Work" })
    const again = await s.connect({ connectionId: "conn-1" })
    expect(again.record.id).toBe("conn-1")
    expect(again.record.account).toEqual({ subject: "conn-1", name: "Work" })
    expect(again.record.authorizedAt).toBeGreaterThan(first.record.authorizedAt)
    expect(s.store.list()).toHaveLength(1)
    await s.close()
  })

  it("adds a connector's scopes when signing in again with that connector", async () => {
    const s = await setup({ connectors: ["calendar"] })
    const first = await s.connect()
    expect(first.record.services).toEqual(["inbox"])
    const again = await s.connect(
      { connectionId: "conn-1", services: ["calendar"] },
      "openid mail.read cal.read",
    )
    expect(again.url.searchParams.get("scope")?.split(" ")).toEqual([
      "openid",
      "mail.read",
      "cal.read",
    ])
    expect(again.record.id).toBe("conn-1")
    expect(again.record.services).toEqual(["inbox", "calendar"])
    await s.close()
  })

  it("returns the account to active after a needs-reauth sign-in again", async () => {
    const s = await setup()
    const first = await s.connect()
    await s.store.setStatus("conn-1", "needs-reauth", { en: "expired" })
    const again = await s.connect({ connectionId: "conn-1" })
    expect(again.record.status).toBe("active")
    expect(again.record.createdAt).toBe(first.record.createdAt)
    await s.close()
  })

  it("expires an unused sign-in", async () => {
    const s = await setup()
    const authorization = await s.authorize()
    s.clock.advance(10 * 60_000 + 1)
    expect(s.signIn.attempts()[0]).toMatchObject({ state: { kind: "failed" } })
    const outcome = await s.signIn.callback(
      new URLSearchParams({
        state: new URL(authorization.url).searchParams.get("state") ?? "",
        code: "code-1",
      }),
    )
    expect(outcome).toMatchObject({ ok: false, status: 400 })
    expect(s.store.list()).toEqual([])
    await s.close()
  })

  it("sends the token endpoint parameters when it exchanges and refreshes", async () => {
    const s = await setup({ tokenParameters: { resource: "https://mcp.test/mcp" } })
    await s.connect()
    expect(s.endpoint.requests.at(-1)?.form.resource).toBe("https://mcp.test/mcp")
    const token = await s.tokens.accessToken("conn-1", { refresh: true })
    expect(token).toMatch(/^access-/)
    expect(s.endpoint.requests.at(-1)?.form).toMatchObject({
      grant_type: "refresh_token",
      resource: "https://mcp.test/mcp",
    })
    await s.close()
  })
})

describe("OAuth clients", () => {
  it("registers a client that the provider registers itself and stores its secret apart", async () => {
    registrations.splice(0)
    const s = await setup({ registered: true, method: "client_secret_post" })
    const first = s.clients.view("acme")
    expect(first).toEqual({
      kind: "registered",
      secretSet: false,
      configured: false,
    })
    await s.connect()
    expect(registrations).toEqual([REDIRECT_URI])
    expect(s.store.client("acme")).toMatchObject({
      provider: "acme",
      clientId: "id",
      authMethod: "client_secret_post",
    })
    expect(await s.vault.clientSecret("acme")).toBe(CLIENT_SECRET)
    expect(s.clients.view("acme")).toEqual({
      kind: "registered",
      clientId: "id",
      secretSet: true,
      configured: true,
    })
    await expect(
      s.clients.configure("acme", { clientId: "manual", clientSecret: { op: "keep" } }),
    ).rejects.toThrow("registers its OAuth client itself")
    await s.close()
  })

  it("registers a public client without a secret", async () => {
    registrations.splice(0)
    const s = await setup({ registered: true, method: "none" })
    await s.connect()
    expect(s.endpoint.requests[0]?.form.client_secret).toBeUndefined()
    expect(s.endpoint.requests[0]?.headers.authorization).toBeUndefined()
    expect(s.clients.view("acme").secretSet).toBe(false)
    expect(await s.vault.clientSecret("acme")).toBeUndefined()
    await s.close()
  })

  it("marks every active account as needing a new sign-in when its client is registered again", async () => {
    registrations.splice(0)
    const s = await setup({ registered: true })
    await s.connect()
    expect(s.store.get("conn-1")?.status).toBe("active")
    await s.clients.register("acme", REDIRECT_URI, new AbortController().signal)
    expect(s.store.get("conn-1")).toMatchObject({
      status: "needs-reauth",
      statusReason: {
        en: "The OAuth client of Acme was registered again. Sign in to this account again.",
      },
    })
    await s.close()
  })

  it("does not mark accounts on the first registration", async () => {
    registrations.splice(0)
    const s = await setup({ registered: true })
    await s.connect()
    expect(registrations).toEqual([REDIRECT_URI])
    expect(s.store.get("conn-1")?.status).toBe("active")
    await s.close()
  })

  it("forgets a registered client and marks its active accounts as needing a new sign-in", async () => {
    registrations.splice(0)
    const s = await setup({ registered: true })
    await s.connect()
    await s.clients.forget("acme")
    expect(s.store.client("acme")).toBeUndefined()
    expect(await s.vault.clientSecret("acme")).toBeUndefined()
    expect(s.clients.view("acme")).toEqual({
      kind: "registered",
      secretSet: false,
      configured: false,
    })
    expect(s.store.get("conn-1")).toMatchObject({
      status: "needs-reauth",
      statusReason: {
        en: "The OAuth client of Acme was forgotten. Sign in to this account again.",
      },
    })
    await s.clients.forget("acme")
    await s.close()
  })

  it("refuses to forget the client of a provider that sets it up by hand", async () => {
    const s = await setup()
    await expect(s.clients.forget("acme")).rejects.toThrow("sets up its OAuth client by hand")
    await s.close()
  })

  it("sets, keeps and clears a hand-made client and its secret", async () => {
    const s = await setup()
    expect(s.clients.view("acme")).toEqual({
      kind: "configured",
      clientId: "id",
      secretSet: true,
      configured: true,
    })
    await s.clients.configure("acme", { clientId: "id", clientSecret: { op: "clear" } })
    expect(s.clients.view("acme")).toMatchObject({ secretSet: false, configured: false })
    expect(await s.vault.clientSecret("acme")).toBeUndefined()
    await s.clients.configure("acme", { clientId: "id", clientSecret: { op: "set", value: "new" } })
    expect(s.clients.view("acme")).toMatchObject({ secretSet: true, configured: true })
    await s.clients.configure("acme", { clientId: "", clientSecret: { op: "keep" } })
    expect(s.clients.view("acme")).toEqual({
      kind: "configured",
      secretSet: true,
      configured: false,
    })
    expect(s.store.client("acme")).toBeUndefined()
    await s.close()
  })

  it("refuses to register for a provider that sets its client up by hand", async () => {
    const s = await setup()
    await expect(
      s.clients.register("acme", REDIRECT_URI, new AbortController().signal),
    ).rejects.toThrow("sets up its OAuth client by hand")
    await s.close()
  })

  for (const method of ["none", "client_secret_post", "client_secret_basic"] as const) {
    it(`sends the client the way "${method}" says on the exchange and the refresh`, async () => {
      const s = await setup({ method })
      await s.store.setClient("acme", { clientId: "id", authMethod: method })
      if (method === "none") await s.vault.writeClientSecret("acme", undefined)
      await s.connect()
      const exchange = s.endpoint.requests[0]
      if (exchange === undefined) throw new Error("no exchange")
      if (method === "client_secret_basic") {
        expect(exchange.headers.authorization).toBe(`Basic ${btoa(`id:${CLIENT_SECRET}`)}`)
        expect(exchange.form.client_secret).toBeUndefined()
      } else if (method === "client_secret_post") {
        expect(exchange.form.client_secret).toBe(CLIENT_SECRET)
        expect(exchange.headers.authorization).toBeUndefined()
      } else {
        expect(exchange.form.client_secret).toBeUndefined()
        expect(exchange.headers.authorization).toBeUndefined()
      }
      await s.tokens.accessToken("conn-1", { refresh: true })
      const refresh = s.endpoint.requests.at(-1)
      expect(refresh?.form.grant_type).toBe("refresh_token")
      if (method === "client_secret_basic") {
        expect(refresh?.headers.authorization).toBe(`Basic ${btoa(`id:${CLIENT_SECRET}`)}`)
      } else if (method === "client_secret_post") {
        expect(refresh?.form.client_secret).toBe(CLIENT_SECRET)
      } else {
        expect(refresh?.form.client_secret).toBeUndefined()
      }
      await s.close()
    })
  }
})
