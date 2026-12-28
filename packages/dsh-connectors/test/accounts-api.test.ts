import { describe, expect, it } from "vitest"
import { CONNECTION_CALLBACK_PATH, type ConnectionProviderReadiness } from "../src/contract"
import type { OAuthFetch } from "../src/host/accounts/oauth"
import {
  accountsRuntimeFixture,
  fakeCredentialProvider,
  fakeManagedProvider,
  fakeOAuthProvider,
  fakeSecretProvider,
  responseOf,
} from "./support/accounts"
import { connector } from "./support/hub"

function fakeOAuthEndpoint() {
  const requests: { url: string; form: Record<string, string> }[] = []
  const codes = new Map<string, string>()
  let issued = 0
  const fetch: OAuthFetch = async (url, init) => {
    const form = Object.fromEntries(new URLSearchParams(init.body))
    requests.push({ url, form })
    if (url.endsWith("/revoke")) return responseOf(200, {})
    if (form.client_secret !== "s3cret") return responseOf(401, { error: "invalid_client" })
    if (form.grant_type === "authorization_code") {
      const scope = codes.get(form.code ?? "")
      if (scope === undefined) return responseOf(400, { error: "invalid_grant" })
      codes.delete(form.code ?? "")
      issued++
      return responseOf(200, {
        access_token: `access-${issued}`,
        expires_in: 3600,
        refresh_token: `refresh-${issued}`,
        scope,
      })
    }
    if (form.grant_type === "refresh_token") {
      issued++
      return responseOf(200, { access_token: `access-${issued}`, expires_in: 3600 })
    }
    return responseOf(400, { error: "invalid_request" })
  }
  return { fetch, requests, codes }
}

const connectors = [
  connector("inbox", { accounts: { kind: "oauth", provider: "acme", scopes: ["mail.read"] } }),
  connector("plainbox", { accounts: { kind: "oauth", provider: "plain", scopes: ["mail.read"] } }),
  connector("notes", { accounts: { kind: "credential", provider: "notes" } }),
  connector("demo", { accounts: { kind: "secret", provider: "mcp-demo" } }),
  connector("pmail", { accounts: { kind: "managed", provider: "proton" } }),
]

async function apiSetup(options: { readonly managedReadiness?: ConnectionProviderReadiness } = {}) {
  const endpoint = fakeOAuthEndpoint()
  const fixture = await accountsRuntimeFixture({ connectors, oauthFetch: endpoint.fetch })
  const api = fixture.runtime.accounts
  fixture.runtime.providers.register(fakeOAuthProvider())
  fixture.runtime.providers.register(
    fakeOAuthProvider({
      id: "plain",
      name: "Plain",
      oauth: {
        authorizationEndpoint: "https://as.test/authorize",
        tokenEndpoint: "https://as.test/token",
        identityScopes: ["openid"],
      },
      async identify() {
        return { subject: "u1", email: "ann@acme.test", name: "Ann" }
      },
    }),
  )
  fixture.runtime.providers.register(fakeCredentialProvider())
  fixture.runtime.providers.register(fakeSecretProvider())
  fixture.runtime.providers.register(
    fakeManagedProvider({
      readiness: {
        read: () => options.managedReadiness ?? { state: "ready" },
        subscribe: () => () => {},
      },
      signIn: {
        begin: async () => ({
          first: {
            kind: "form",
            id: "go",
            fields: [{ key: "code", kind: "text", required: true }],
          },
          submit: async () => ({
            kind: "done",
            account: { subject: "mu1", email: "mail@proton.test", name: "Mail" },
            reference: { bridgeUserId: "b-mu1" },
          }),
          end: async () => {},
        }),
      },
    }),
  )
  for (const provider of ["acme", "plain"]) {
    await api.configureClient(provider, {
      clientId: "id",
      clientSecret: { op: "set", value: "s3cret" },
    })
  }
  const authorize = async (provider: string, service: string) => {
    const authorization = await api.authorize({
      provider,
      services: [service],
      origin: "https://dsh.example",
      label: "Work",
    })
    const url = new URL(authorization.url)
    const code = `code-${endpoint.codes.size + 1}`
    endpoint.codes.set(code, "openid mail.read")
    return { authorization, url, code }
  }
  const callback = async (url: URL, code: string) => {
    const query = new URLSearchParams({
      state: url.searchParams.get("state") ?? "",
      code,
    })
    return fixture.runtime.callback(
      new Request(`https://dsh.example${CONNECTION_CALLBACK_PATH}?${query.toString()}`),
    )
  }
  return { fixture, endpoint, api, authorize, callback }
}

describe("the accounts API", () => {
  it("forgets a registered OAuth client so that it can be registered again", async () => {
    const endpoint = fakeOAuthEndpoint()
    const fixture = await accountsRuntimeFixture({
      connectors: [
        connector("localbox", {
          accounts: { kind: "oauth", provider: "local", scopes: ["mail.read"] },
        }),
      ],
      oauthFetch: endpoint.fetch,
    })
    const api = fixture.runtime.accounts
    fixture.runtime.providers.register(fakeCredentialProvider())
    fixture.runtime.providers.register(
      fakeOAuthProvider({
        id: "local",
        name: "Local",
        client: {
          kind: "registered",
          async register() {
            return {
              clientId: "id",
              clientSecret: "s3cret",
              tokenEndpointAuthMethod: "client_secret_post",
            }
          },
        },
      }),
    )
    const authorization = await api.authorize({
      provider: "local",
      services: ["localbox"],
      origin: "https://dsh.example",
      label: "Work",
    })
    const url = new URL(authorization.url)
    const code = "code-1"
    endpoint.codes.set(code, "openid mail.read")
    const response = await fixture.runtime.callback(
      new Request(
        `https://dsh.example${CONNECTION_CALLBACK_PATH}?${new URLSearchParams({
          state: url.searchParams.get("state") ?? "",
          code,
        }).toString()}`,
      ),
    )
    expect(response.status).toBe(200)
    expect(api.providers().find((provider) => provider.id === "local")?.method).toMatchObject({
      kind: "oauth",
      client: { kind: "registered", configured: true },
    })
    const [connection] = api.connections()
    if (connection === undefined) throw new Error("no connection")
    const view = await api.forgetClient("local")
    expect(view.method).toMatchObject({
      kind: "oauth",
      client: { kind: "registered", configured: false },
    })
    expect(api.connections()[0]).toMatchObject({ id: connection.id, status: "needs-reauth" })
    await expect(api.forgetClient("notes")).rejects.toThrow("does not sign in with OAuth")
    await fixture.close()
  })

  it("lists providers and connections", async () => {
    const s = await apiSetup()
    const providers = s.api.providers()
    expect(providers.map((provider) => provider.id).sort()).toEqual([
      "acme",
      "mcp-demo",
      "notes",
      "plain",
      "proton",
    ])
    expect(providers.find((provider) => provider.id === "acme")?.method).toMatchObject({
      kind: "oauth",
      callbackPath: CONNECTION_CALLBACK_PATH,
      client: { kind: "configured", clientId: "id", secretSet: true, configured: true },
    })
    expect(providers.find((provider) => provider.id === "notes")?.method).toMatchObject({
      kind: "credential",
      fields: expect.any(Array),
    })
    expect(s.api.connections()).toEqual([])
    expect(s.api.snapshot()).toEqual({
      providers,
      connections: [],
      attempts: [],
      removals: [],
    })
    await s.fixture.close()
  })

  it("passes the default server of an asked provider to the sign-in screen", async () => {
    const s = await apiSetup()
    s.fixture.runtime.providers.register(
      fakeCredentialProvider({
        id: "notes-default",
        name: "Notes Default",
        server: {
          kind: "asked",
          label: { en: "Notes URL", ja: "Notes の URL" },
          example: "https://notes.example.com",
          default: "https://notes.example.com",
        },
      }),
    )
    const provider = s.api.providers().find((each) => each.id === "notes-default")
    expect(provider?.method).toMatchObject({
      kind: "credential",
      server: {
        kind: "asked",
        label: { en: "Notes URL", ja: "Notes の URL" },
        example: "https://notes.example.com",
        default: "https://notes.example.com",
      },
    })
    await s.fixture.close()
  })

  it("keeps the failure code of a managed provider", async () => {
    const readiness: ConnectionProviderReadiness = {
      state: "failed",
      code: "missing-pass",
      reason: "pass is not installed on the Host",
    }
    const s = await apiSetup({ managedReadiness: readiness })
    const provider = s.api.providers().find((each) => each.id === "proton")
    expect(provider?.method).toEqual({ kind: "managed", readiness })
    await s.fixture.close()
  })

  it("starts and finishes OAuth sign-in through the callback page, renames and revokes it", async () => {
    const s = await apiSetup()
    const { authorization, url, code } = await s.authorize("acme", "inbox")
    expect(authorization.redirectUri).toBe(`https://dsh.example${CONNECTION_CALLBACK_PATH}`)
    const response = await s.callback(url, code)
    expect(response.status).toBe(200)
    const page = await response.text()
    expect(page).toContain("Acme account connected")
    expect(page).toContain("Work &#60;ann@acme.test&#62;")
    expect(response.headers.get("cache-control")).toBe("no-store")
    const [connection] = s.api.connections()
    if (connection === undefined) throw new Error("no connection")
    expect(connection).toMatchObject({
      provider: "acme",
      method: "oauth",
      label: "Work",
      services: ["inbox"],
      account: { subject: "subject-access-1", email: "ann@acme.test" },
      grantedScopes: ["openid", "mail.read"],
    })
    const renamed = await s.api.rename(connection.id, " Home ")
    expect(renamed.label).toBe("Home")
    await expect(s.api.rename(connection.id, "  ")).rejects.toThrow("empty")
    await expect(s.api.rename("missing", "Home")).rejects.toThrow("no such connection")
    const removal = await s.api.disconnect(connection.id)
    expect(removal).toEqual({ connectionId: connection.id, revoked: true })
    expect(s.endpoint.requests.some((request) => request.url.endsWith("/revoke"))).toBe(true)
    expect(s.endpoint.requests.find((request) => request.url.endsWith("/revoke"))?.form.token).toBe(
      "refresh-1",
    )
    expect(s.api.connections()).toEqual([])
    expect(s.fixture.credentials.records.has(`connector-hub/connection-${connection.id}`)).toBe(
      false,
    )
    await s.fixture.close()
  })

  it("shows a sign-in failed page for an unknown state", async () => {
    const s = await apiSetup()
    const response = await s.fixture.runtime.callback(
      new Request("https://dsh.example/callback?state=missing&code=x"),
    )
    expect(response.status).toBe(400)
    expect(await response.text()).toContain("Sign-in failed")
    const noGet = await s.fixture.runtime.callback(
      new Request("https://dsh.example/callback", { method: "POST" }),
    )
    expect(noGet.status).toBe(204)
    await s.fixture.close()
  })

  it("removes an OAuth connection whose provider has no revocation endpoint", async () => {
    const s = await apiSetup()
    const { url, code } = await s.authorize("plain", "plainbox")
    expect((await s.callback(url, code)).status).toBe(200)
    const [connection] = s.api.connections()
    if (connection === undefined) throw new Error("no connection")
    const removal = await s.fixture.runtime.accounts.disconnect(connection.id)
    expect(removal).toMatchObject({
      connectionId: connection.id,
      revoked: false,
      reason: expect.stringContaining("no revocation"),
    })
    expect(s.api.connections()).toEqual([])
    await s.fixture.close()
  })

  it("connects and removes credential and secret accounts and keeps their secrets out of the store", async () => {
    const s = await apiSetup()
    const credential = await s.api.connectCredential({
      provider: "notes",
      services: ["notes"],
      server: "https://notes.test",
      values: { "api-key": "key-ann1" },
    })
    if (!credential.connected) throw new Error(credential.reason.en)
    expect(credential.view).toMatchObject({
      method: "credential",
      provider: "notes",
      server: "https://notes.test",
      label: "Ann (notes.test)",
      services: ["notes"],
    })
    const credentialRecord = s.fixture.credentials.records.get(
      `connector-hub/credential-${credential.view.id}`,
    )
    expect(credentialRecord).toMatchObject({ payload: { secrets: { "api-key": "key-ann1" } } })
    const credentialRemoval = await s.api.disconnect(credential.view.id)
    expect(credentialRemoval).toMatchObject({
      connectionId: credential.view.id,
      revoked: false,
      reason: expect.stringContaining("the key is still at Notes"),
    })
    expect(
      s.fixture.credentials.records.has(`connector-hub/credential-${credential.view.id}`),
    ).toBe(false)

    const secret = await s.api.connectCredential({
      provider: "mcp-demo",
      services: ["demo"],
      values: { TOKEN: "abc", TEAM: "one" },
      label: "work",
    })
    if (!secret.connected) throw new Error(secret.reason.en)
    expect(secret.view).toMatchObject({
      method: "secret",
      provider: "mcp-demo",
      label: "work",
      services: ["demo"],
    })
    expect(
      s.fixture.credentials.records.get(`connector-hub/secret-${secret.view.id}`),
    ).toMatchObject({ payload: { secrets: { TOKEN: "abc", TEAM: "one" } } })
    expect(
      JSON.stringify(s.fixture.facility.records("dsh_connector_accounts", "connections")),
    ).not.toContain("key-ann1")
    const secretRemoval = await s.api.disconnect(secret.view.id)
    expect(secretRemoval).toEqual({ connectionId: secret.view.id, revoked: true })
    expect(s.fixture.credentials.records.has(`connector-hub/secret-${secret.view.id}`)).toBe(false)
    expect(s.api.connections()).toEqual([])
    await s.fixture.close()
  })

  it("starts, continues and removes a managed sign-in", async () => {
    const s = await apiSetup()
    const begun = await s.api.begin({
      provider: "proton",
      services: ["pmail"],
      label: "Mail",
    })
    expect(begun.state).toEqual({ kind: "step", stepId: "go" })
    expect(s.api.attempt(begun.id)).toMatchObject({
      live: true,
      step: {
        kind: "form",
        id: "go",
        fields: [{ key: "code", kind: "text", required: true }],
      },
    })
    const done = await s.api.submit(begun.id, "go", { values: { code: "1" } })
    expect(done.state).toMatchObject({ kind: "connected" })
    const [connection] = s.api.connections()
    if (connection === undefined) throw new Error("no connection")
    expect(connection).toMatchObject({
      method: "managed",
      provider: "proton",
      label: "Mail",
      account: { subject: "mu1", email: "mail@proton.test", name: "Mail" },
    })
    const removal = await s.api.disconnect(connection.id)
    expect(removal).toEqual({ connectionId: connection.id, revoked: true })
    expect(s.api.connections()).toEqual([])
    await s.fixture.close()
  })
})

describe("the accounts runtime", () => {
  it("reloads a stored OAuth client secret when it starts again", async () => {
    const endpoint = fakeOAuthEndpoint()
    const first = await accountsRuntimeFixture({ connectors, oauthFetch: endpoint.fetch })
    first.runtime.providers.register(fakeOAuthProvider())
    await first.runtime.accounts.configureClient("acme", {
      clientId: "id",
      clientSecret: { op: "set", value: "s3cret" },
    })
    expect(
      first.runtime.accounts.providers().find((provider) => provider.id === "acme")?.method,
    ).toMatchObject({
      kind: "oauth",
      client: { kind: "configured", clientId: "id", secretSet: true, configured: true },
    })
    const { facility, credentials } = first
    await first.close()
    const second = await accountsRuntimeFixture({
      connectors,
      oauthFetch: endpoint.fetch,
      facility,
      credentials,
    })
    second.runtime.providers.register(fakeOAuthProvider())
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(
      second.runtime.accounts.providers().find((provider) => provider.id === "acme")?.method,
    ).toMatchObject({
      kind: "oauth",
      client: { kind: "configured", clientId: "id", secretSet: true, configured: true },
    })
    await second.close()
  })
})
