import { describe, expect, it } from "vitest"
import type {
  CredentialCheck,
  CredentialConnectionProvider,
  CredentialOpened,
  SecretConnectionProvider,
} from "../src/contract"
import { createConnectionAccess } from "../src/host/accounts/access"
import { createOAuthClients } from "../src/host/accounts/clients"
import { createSignInCompletion } from "../src/host/accounts/complete-signin"
import type { CredentialFetch } from "../src/host/accounts/credential-http"
import {
  createCredentialRecords,
  createSecretValueRecords,
} from "../src/host/accounts/credential-records"
import { createCredentialSignIn } from "../src/host/accounts/credential-signin"
import { createConnectionOpener } from "../src/host/accounts/open"
import { createConnectionProviders } from "../src/host/accounts/providers"
import { createSecretSignIn } from "../src/host/accounts/secret-signin"
import { createConnectionServices } from "../src/host/accounts/services"
import { createConnectionTokens } from "../src/host/accounts/tokens"
import { createConnectionVault } from "../src/host/accounts/vault"
import type { SecretBytes } from "../src/shared/secret-bytes"
import {
  accountsStoreFixture,
  fakeCredentialProvider,
  fakeSecretProvider,
  memoryCredentials,
} from "./support/accounts"
import { connector } from "./support/hub"

interface Seen {
  readonly method: string
  readonly path: string
  readonly search: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
}

interface FakeUser {
  readonly team: string
  readonly id: string
  readonly name: string
  readonly email?: string
}

const ANN: FakeUser = { team: "t1", id: "u1", name: "Ann", email: "ann@notes.test" }

function fakeNotesFetch(keys: Map<string, FakeUser>) {
  const seen: Seen[] = []
  const fetch: CredentialFetch = async (url, init) => {
    const target = new URL(url)
    const headers: Record<string, string> = {}
    for (const [name, value] of Object.entries(init.headers)) headers[name.toLowerCase()] = value
    const body = init.body === undefined ? "" : new TextDecoder().decode(init.body)
    seen.push({
      method: init.method,
      path: target.pathname,
      search: target.search,
      headers,
      body,
    })
    const bearer = headers.authorization?.replace(/^Bearer /, "")
    const user = bearer === undefined ? undefined : keys.get(bearer)
    if (user === undefined) {
      return new Response(JSON.stringify({ error: "authentication_required" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      })
    }
    if (target.pathname.endsWith("/api/auth.info")) {
      return new Response(
        JSON.stringify({
          data: {
            user: {
              id: user.id,
              name: user.name,
              ...(user.email === undefined ? {} : { email: user.email }),
            },
            team: { id: user.team },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )
    }
    return new Response(JSON.stringify({ ok: true, query: target.search }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  }
  return { fetch, seen, keys }
}

function httpVerifyingProvider(over: Partial<CredentialConnectionProvider<CredentialOpened>> = {}) {
  const checks: CredentialCheck[] = []
  const provider = fakeCredentialProvider({
    async verify(check, signal) {
      checks.push(check)
      const answer = await check.http.request({
        method: "POST",
        path: "/api/auth.info",
        body: { kind: "json", value: {} },
        maxResponseBytes: 65_536,
        timeoutMs: 5_000,
        signal,
      })
      if (answer.status === 401) {
        return {
          ok: false,
          reason: { en: "Notes refused the key", ja: "Notes がキーを断りました" },
        }
      }
      const parsed = JSON.parse(new TextDecoder().decode(answer.body)) as {
        data: { user: { id: string; name: string; email?: string }; team: { id: string } }
      }
      return {
        ok: true,
        account: {
          subject: `${parsed.data.team.id}:${parsed.data.user.id}`,
          name: parsed.data.user.name,
          ...(parsed.data.user.email === undefined ? {} : { email: parsed.data.user.email }),
        },
        label: parsed.data.user.name,
      }
    },
    open: (opened) => opened,
    ...over,
  })
  return { provider, checks }
}

async function credentialSetup(
  options: {
    readonly provider?: Partial<CredentialConnectionProvider<unknown>>
    readonly keys?: Map<string, FakeUser>
    readonly connectors?: ReturnType<typeof connector>[]
  } = {},
) {
  const fixture = await accountsStoreFixture()
  const credentials = memoryCredentials()
  const vault = createConnectionVault(credentials)
  const credentialRecords = createCredentialRecords(credentials)
  const secretRecords = createSecretValueRecords(credentials)
  const server = fakeNotesFetch(options.keys ?? new Map([["key-ann1", ANN]]))
  const providers = createConnectionProviders()
  const connectors = options.connectors ?? [
    connector("notes", { accounts: { kind: "credential", provider: "notes" } }),
  ]
  const services = createConnectionServices({ list: () => connectors }, providers)
  const base = httpVerifyingProvider()
  const provider = {
    ...base.provider,
    ...options.provider,
  } as CredentialConnectionProvider<unknown>
  providers.register(provider)
  const logs: string[] = []
  const clients = createOAuthClients({ store: fixture.store, vault, providers, warn: () => {} })
  const tokens = createConnectionTokens({
    store: fixture.store,
    vault,
    providers,
    client: (id) => clients.credentials(id),
    fetch: async () => {
      throw new Error("no OAuth here")
    },
    now: () => 1000,
    deadline: (ms) => AbortSignal.timeout(ms),
  })
  const open = createConnectionAccess({
    providers,
    store: fixture.store,
    tokens,
    credentials: credentialRecords,
    secrets: secretRecords,
    fetch: server.fetch,
    deadline: (ms) => AbortSignal.timeout(ms),
    warn: (message) => logs.push(message),
  })
  const opener = createConnectionOpener({
    store: fixture.store,
    open,
    deadline: (ms) => AbortSignal.timeout(ms),
  })
  let connectionIds = 0
  const complete = createSignInCompletion({
    store: fixture.store,
    newConnectionId: () => `conn-${++connectionIds}`,
    now: () => 1000,
  })
  const signIn = createCredentialSignIn({
    providers,
    services,
    store: fixture.store,
    complete,
    records: credentialRecords,
    fetch: server.fetch,
    deadline: (ms) => AbortSignal.timeout(ms),
    warn: (message) => logs.push(message),
  })
  const connect = (request: Record<string, unknown> = {}) =>
    signIn.connect({
      provider: "notes",
      services: ["notes"],
      server: "https://notes.test",
      values: { "api-key": "key-ann1" },
      ...request,
    })
  return {
    ...fixture,
    credentials,
    vault,
    credentialRecords,
    secretRecords,
    server,
    providers,
    services,
    provider,
    base,
    logs,
    clients,
    tokens,
    open,
    opener,
    complete,
    signIn,
    connect,
    close: fixture.close,
  }
}

const connected = async (
  result: Awaited<ReturnType<typeof credentialSetup>>["signIn"] extends {
    connect(input: unknown): Promise<infer R>
  }
    ? R
    : never,
) => {
  if (!result.connected) throw new Error(`not connected: ${result.reason.en}`)
  return result.record
}

const textsOf = async (values: Readonly<Record<string, SecretBytes>>) => {
  const decoder = new TextDecoder()
  const texts: Record<string, string> = {}
  for (const [key, value] of Object.entries(values)) {
    texts[key] = await value.copy().use((bytes) => decoder.decode(bytes))
  }
  return texts
}

describe("connecting a credential account", () => {
  it("checks the key, stores the secret apart and opens the account with server and parameters", async () => {
    const s = await credentialSetup()
    const record = await connected(
      await s.connect({ values: { "api-key": "key-ann1", workspace: "docs" } }),
    )
    expect(record).toMatchObject({
      id: "conn-1",
      provider: "notes",
      label: "Ann (notes.test)",
      account: { subject: "t1:u1", email: "ann@notes.test", name: "Ann" },
      authority: {
        kind: "credential",
        server: "https://notes.test",
        parameters: { workspace: "docs" },
      },
      status: "active",
      services: ["notes"],
    })
    expect(s.credentials.records.get("connector-hub/credential-conn-1")).toEqual({
      kind: "grant",
      payload: { version: 1, secrets: { "api-key": "key-ann1" } },
    })
    expect(s.server.seen.map((request) => [request.method, request.path])).toContainEqual([
      "POST",
      "/api/auth.info",
    ])
    expect(s.server.seen[0]?.headers.authorization).toBe("Bearer key-ann1")
    expect(s.store.list()).toEqual([record])
    const opened = await s.open(record, new AbortController().signal)
    const access = opened.connection.access as CredentialOpened
    expect(access.server).toBe("https://notes.test")
    expect(access.parameters).toEqual({ workspace: "docs" })
    expect(access.info).toMatchObject({ id: "conn-1", method: "credential" })
    const answer = await access.http.request({
      method: "GET",
      path: "/api/documents",
      maxResponseBytes: 1000,
      timeoutMs: 1000,
      signal: new AbortController().signal,
    })
    expect(answer.status).toBe(200)
    expect(JSON.parse(new TextDecoder().decode(answer.body))).toMatchObject({ ok: true })
    await opened.release()
    await expect(
      access.http.request({
        method: "GET",
        path: "/api/documents",
        maxResponseBytes: 1000,
        timeoutMs: 1000,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("released")
    expect(JSON.stringify([record, access.info])).not.toContain("key-ann1")
    await s.close()
  })

  it("refuses a key the server does not accept, with the provider's reason", async () => {
    const s = await credentialSetup()
    expect(await s.connect({ values: { "api-key": "key-nobody" } })).toEqual({
      connected: false,
      reason: { en: "Notes refused the key", ja: "Notes がキーを断りました" },
    })
    expect(s.store.list()).toEqual([])
    expect(s.credentials.records.size).toBe(0)
    await s.close()
  })

  it("hides a provider error, logs it, and stores nothing", async () => {
    const s = await credentialSetup({
      provider: {
        async verify(check, signal) {
          await check.http.request({
            method: "GET",
            path: "/api/auth.info",
            maxResponseBytes: 100,
            timeoutMs: 1000,
            signal,
          })
          throw new Error("the service said: bad team")
        },
      },
    })
    expect(await s.connect()).toEqual({
      connected: false,
      reason: {
        en: "Notes could not check the key.",
        ja: "Notes はキーを確かめられませんでした。",
      },
    })
    expect(s.logs.some((line) => line.includes("the service said: bad team"))).toBe(true)
    expect(JSON.stringify(s.logs)).not.toContain("key-ann1")
    expect(s.store.list()).toEqual([])
    await s.close()
  })

  it("refuses values that do not fit the provider, naming the field but never its value", async () => {
    const s = await credentialSetup()
    const cases: [Record<string, unknown>, string][] = [
      [{ values: "key" }, "the values must be an object"],
      [{ values: { "api-key": "key-ann1", token: "x" } }, '"token" is not a field of Notes'],
      [{ values: {} }, 'the field "API key" is required'],
      [{ values: { "api-key": 7 } }, 'the field "API key" must be text'],
      [{ values: { "api-key": `key-${"a".repeat(40)}` } }, 'the field "API key" is longer than 40'],
      [{ values: { "api-key": "KEY-SECRET9" } }, 'the field "API key" does not match its pattern'],
      [
        { values: { "api-key": "key-ann1", workspace: "w".repeat(21) } },
        'the field "Workspace" is longer than 20',
      ],
      [{ server: undefined }, '"server" is required to connect a new account'],
      [{ server: "ftp://notes.test" }, "the server URL must be an https or http URL"],
      [{ server: "http://notes.test", plainHttp: undefined }, "agree to it before you connect"],
      [{ server: "http://notes.test", plainHttp: "yes" }, "plainHttp must be true"],
      [{ server: "https://notes.test", plainHttp: true }, "plainHttp is only for an http URL"],
      [{ provider: "missing" }, "the provider is not registered"],
      [{ services: ["mail"] }, '"mail" is not a connector of Notes'],
    ]
    const errors: string[] = []
    for (const [change, problem] of cases) {
      const failed = await s.connect(change).then(
        () => "connected",
        (error: Error) => error.message,
      )
      errors.push(failed)
      expect(failed).toContain(problem)
    }
    expect(JSON.stringify(errors)).not.toContain("KEY-SECRET9")
    expect(s.server.seen).toEqual([])
    expect(s.store.list()).toEqual([])
    expect(s.credentials.records.size).toBe(0)
    await s.close()
  })

  it("connects a named credential provider by its name, within the label limits", async () => {
    const s = await credentialSetup({
      provider: {
        identity: "named",
        async verify(check, signal) {
          await check.http.request({
            method: "GET",
            path: "/api/auth.info",
            maxResponseBytes: 100,
            timeoutMs: 1000,
            signal,
          })
          return { ok: true }
        },
      },
    })
    await expect(s.connect({ label: undefined })).rejects.toThrow("needs a name")
    await expect(s.connect({ label: "   " })).rejects.toThrow("empty")
    await expect(s.connect({ label: "a".repeat(61) })).rejects.toThrow("60")
    const record = await connected(await s.connect({ label: "Work" }))
    expect(record.account).toEqual({ subject: "conn-1", name: "Work" })
    expect(record.label).toBe("Work")
    const again = await connected(
      await s.connect({
        connectionId: record.id,
        label: "Work",
        values: { "api-key": "key-ann1" },
        server: undefined,
        services: undefined,
      }),
    )
    expect(again.id).toBe(record.id)
    expect(again.label).toBe("Work")
    await s.close()
  })

  it("refuses a provider that gives an account to a named provider, or no account to a verified one", async () => {
    const named = await credentialSetup({
      provider: {
        identity: "named",
        async verify() {
          return { ok: true, account: { subject: "u1" } }
        },
      },
    })
    await expect(named.connect({ label: "Work" })).rejects.toThrow("must not")
    const verified = await credentialSetup({
      provider: {
        async verify() {
          return { ok: true }
        },
      },
    })
    await expect(verified.connect()).rejects.toThrow("no account")
    await named.close()
    await verified.close()
    const s = await credentialSetup({
      provider: {
        async verify() {
          return { ok: true, account: { subject: "" } }
        },
      },
    })
    await expect(s.connect()).rejects.toThrow("without a subject")
    await s.close()
  })

  it("enters the key again into the same connection, keeping the server, label and services", async () => {
    const s = await credentialSetup()
    const first = await connected(await s.connect({ label: "Work wiki" }))
    await s.store.setStatus(first.id, "needs-reauth", {
      en: "Notes did not accept the key (HTTP 401)",
    })
    const again = await connected(
      await s.connect({
        connectionId: first.id,
        values: { "api-key": "key-ann1" },
        plainHttp: undefined,
        server: undefined,
        services: undefined,
      }),
    )
    expect(again.id).toBe(first.id)
    expect(again.label).toBe("Work wiki")
    expect(again.status).toBe("active")
    expect(again.authorizedAt).toBeGreaterThan(first.authorizedAt)
    expect(again.services).toEqual(["notes"])
    await expect(
      s.connect({
        connectionId: first.id,
        values: { "api-key": "key-ann1" },
        server: "https://other.test",
        services: undefined,
      }),
    ).rejects.toThrow('"server" is not part of a key re-entry')
    await expect(
      s.connect({
        connectionId: first.id,
        values: { "api-key": "key-ann1" },
        server: undefined,
        services: ["notes"],
      }),
    ).rejects.toThrow('"services" is not part of a sign-in again')
    await s.close()
  })

  it("keeps two servers apart even when the same account is on both", async () => {
    const keys = new Map([
      ["key-ann1", ANN],
      ["key-ann9", ANN],
    ])
    const s = await credentialSetup({ keys })
    const first = await connected(await s.connect())
    const second = await connected(
      await s.connect({ server: "https://other.test", values: { "api-key": "key-ann9" } }),
    )
    expect(second.id).not.toBe(first.id)
    expect(s.store.list().map((record) => record.account.subject)).toEqual(["t1:u1", "t1:u1"])
    expect(s.server.seen).toHaveLength(2)
    await s.close()
  })

  it("does not fill in a default server when the sign-in sends none", async () => {
    const s = await credentialSetup({
      provider: {
        server: {
          kind: "asked",
          label: { en: "Notes URL", ja: "Notes の URL" },
          example: "https://notes.example.com",
          default: "https://notes.example.com",
        },
      },
    })
    await expect(s.connect({ server: undefined })).rejects.toThrow(
      '"server" is required to connect a new account',
    )
    expect(s.server.seen).toEqual([])
    expect(s.store.list()).toEqual([])
    await s.close()
  })

  it("refuses an http server without consent and accepts it with consent", async () => {
    const s = await credentialSetup()
    await expect(s.connect({ server: "http://notes.test" })).rejects.toThrow("agree to it")
    const record = await connected(
      await s.connect({ server: "http://notes.test", plainHttp: true }),
    )
    expect(record.authority).toMatchObject({ kind: "credential", server: "http://notes.test" })
    await s.close()
  })

  it("keeps a key out of the connection view", async () => {
    const s = await credentialSetup()
    const record = await connected(await s.connect())
    const opened = await s.opener(record.id)
    expect(JSON.stringify(opened.connection.info)).not.toContain("key-ann1")
    await opened.release()
    await s.close()
  })
})

describe("a secret connection", () => {
  const setupSecret = async () => {
    const fixture = await accountsStoreFixture()
    const credentials = memoryCredentials()
    const credentialRecords = createCredentialRecords(credentials)
    const secretRecords = createSecretValueRecords(credentials)
    const providers = createConnectionProviders()
    const connectors = [connector("demo", { accounts: { kind: "secret", provider: "mcp-demo" } })]
    const services = createConnectionServices({ list: () => connectors }, providers)
    const opened: { connectionId: string; values: Readonly<Record<string, SecretBytes>> }[] = []
    const provider: SecretConnectionProvider<unknown> = fakeSecretProvider({
      open: (openedValues) => {
        opened.push({ connectionId: openedValues.info.id, values: openedValues.values })
        return openedValues
      },
    })
    providers.register(provider)
    const vault = createConnectionVault(credentials)
    const clients = createOAuthClients({ store: fixture.store, vault, providers, warn: () => {} })
    const tokens = createConnectionTokens({
      store: fixture.store,
      vault,
      providers,
      client: (id) => clients.credentials(id),
      fetch: async () => {
        throw new Error("no OAuth here")
      },
      now: () => 1000,
      deadline: (ms) => AbortSignal.timeout(ms),
    })
    const open = createConnectionAccess({
      providers,
      store: fixture.store,
      tokens,
      credentials: credentialRecords,
      secrets: secretRecords,
      fetch: async () => {
        throw new Error("no HTTP here")
      },
      deadline: (ms) => AbortSignal.timeout(ms),
      warn: () => {},
    })
    let connectionIds = 0
    const complete = createSignInCompletion({
      store: fixture.store,
      newConnectionId: () => `conn-${++connectionIds}`,
      now: () => 1000,
    })
    const signIn = createSecretSignIn({
      providers,
      services,
      store: fixture.store,
      complete,
      records: secretRecords,
    })
    const connect = (request: Record<string, unknown> = {}) =>
      signIn.connect({
        provider: "mcp-demo",
        services: ["demo"],
        values: { TOKEN: "abc", TEAM: "one" },
        label: "work",
        ...request,
      })
    return {
      ...fixture,
      credentials,
      secretRecords,
      providers,
      open,
      connect,
      opened,
      close: fixture.close,
    }
  }

  it("stores the values apart and opens with them", async () => {
    const s = await setupSecret()
    const result = await s.connect()
    if (!result.connected) throw new Error("not connected")
    const view = result.record
    expect(view).toMatchObject({
      provider: "mcp-demo",
      label: "work",
      account: { subject: view.id, name: "work" },
      services: ["demo"],
      authority: { kind: "secret" },
    })
    expect(s.credentials.records.get(`connector-hub/secret-${view.id}`)).toMatchObject({
      payload: { secrets: { TOKEN: "abc", TEAM: "one" } },
    })
    const opened = await s.open(view, new AbortController().signal)
    const access = opened.connection.access as { values: Readonly<Record<string, SecretBytes>> }
    expect(await textsOf(access.values)).toEqual({ TOKEN: "abc", TEAM: "one" })
    expect(s.opened.map((entry) => entry.connectionId)).toEqual([view.id])
    await opened.release()
    expect(Object.values(access.values).every((value) => value.spent)).toBe(true)
    await s.close()
  })

  it("enters the values again by the connection id and refuses missing or long values", async () => {
    const s = await setupSecret()
    const first = await s.connect()
    if (!first.connected) throw new Error("not connected")
    const again = await s.connect({
      connectionId: first.record.id,
      values: { TOKEN: "def", TEAM: "two" },
      services: undefined,
    })
    if (!again.connected) throw new Error("not connected")
    expect(again.record.id).toBe(first.record.id)
    expect(s.credentials.records.get(`connector-hub/secret-${first.record.id}`)).toMatchObject({
      payload: { secrets: { TOKEN: "def", TEAM: "two" } },
    })
    await expect(s.connect({ values: { TOKEN: "abc" } })).rejects.toThrow(
      'the field "Team" is required',
    )
    await expect(s.connect({ values: { TOKEN: "a".repeat(8193), TEAM: "one" } })).rejects.toThrow(
      'the field "Token" is longer than 8192 characters',
    )
    await s.close()
  })
})

describe("using a credential connection", () => {
  it("marks the account for a new key when the server refuses its key during use", async () => {
    const s = await credentialSetup()
    const record = await connected(await s.connect())
    const opened = await s.open(record, new AbortController().signal)
    const access = opened.connection.access as CredentialOpened
    s.server.keys.delete("key-ann1")
    const answer = await access.http.request({
      method: "GET",
      path: "/api/documents",
      maxResponseBytes: 1000,
      timeoutMs: 1000,
      signal: new AbortController().signal,
    })
    expect(answer.status).toBe(401)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.store.get(record.id)).toMatchObject({
      status: "needs-reauth",
      statusReason: { en: "Notes did not accept the key (HTTP 401)" },
    })
    await opened.release()
    await s.close()
  })
})
