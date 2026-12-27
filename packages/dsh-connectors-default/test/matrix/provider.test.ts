import { afterEach, describe, expect, it } from "vitest"
import { matrixProvider } from "../../src/matrix/host/provider"
import { botSubject, connectedView, connectionsSetup, OWNER } from "../support/harness"
import { BOT, createFakeMatrix, type FakeMatrix, GUEST } from "./support/fake-matrix"

const opened: FakeMatrix[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

async function world(options: Parameters<typeof createFakeMatrix>[0] = {}) {
  const fake = createFakeMatrix(options)
  await fake.listen()
  opened.push(fake)
  const provider = matrixProvider({
    fetchDownload: (url, init) => fetch(url, init),
    deadline: (ms) => AbortSignal.timeout(ms),
  })
  const setup = connectionsSetup({
    providers: [provider],
    connectors: [],
    fetch: async () => {
      throw new Error("no OAuth here")
    },
  })
  const attempt = (token = BOT.token, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "matrix",
      services: ["matrix"],
      server: fake.url,
      values: { "access-token": token },
      plainHttp: true,
      subject: botSubject("b1"),
      ...request,
    })
  const connect = async (token = BOT.token, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(token, request))
  return { setup, fake, provider, attempt, connect }
}

describe("connecting a Matrix account with an access token", () => {
  it("checks the token with whoami and names the account by its user id", async () => {
    const { fake, setup, connect } = await world()
    const view = await connect()
    expect(view).toMatchObject({
      provider: "matrix",
      method: "credential",
      server: fake.url,
      label: `${BOT.id} (${new URL(fake.url).host})`,
      account: { subject: BOT.id },
      status: "active",
    })
    expect(view.account).not.toHaveProperty("email")
    expect(view.account).not.toHaveProperty("name")
    const [check] = fake.calls("/_matrix/client/v3/account/whoami")
    expect(check?.method).toBe("GET")
    expect(check?.headers.authorization).toBe(`Bearer ${BOT.token}`)
    expect(JSON.stringify([setup.log, view, setup.connectionStore.list()])).not.toContain(BOT.token)
  })

  it("says so when Matrix does not accept the token", async () => {
    const { setup, attempt } = await world()
    const result = await attempt("wrong-token")
    expect(result).toMatchObject({
      connected: false,
      reason: {
        en: expect.stringContaining("did not accept the access token"),
        ja: expect.stringContaining("アクセストークン"),
      },
    })
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("does not connect a guest account", async () => {
    const { attempt } = await world()
    expect(await attempt(GUEST.token)).toMatchObject({
      connected: false,
      reason: {
        en: expect.stringContaining("Guest accounts are not supported"),
        ja: expect.stringContaining("ゲストアカウント"),
      },
    })
  })

  it("says the URL is wrong when it does not answer like Matrix", async () => {
    const { fake, attempt } = await world()
    expect(await attempt(BOT.token, { server: `${fake.url}/not-matrix` })).toMatchObject({
      connected: false,
      reason: {
        en: "This URL did not answer like a Matrix homeserver. Check the URL.",
        ja: "このURLは Matrix のホームサーバーとして応答しませんでした。URLを確かめてください。",
      },
    })
  })

  it("shows the address a homeserver URL forwards to", async () => {
    const { fake, attempt } = await world()
    expect(await attempt(BOT.token, { server: `${fake.url}/moved` })).toMatchObject({
      connected: false,
      reason: {
        en: "This URL forwards to https://matrix.example.org. Enter that URL instead.",
        ja: "このURLは https://matrix.example.org に転送されます。転送先のURLを入れてください。",
      },
    })
  })

  it("tells how long to wait when the homeserver is rate limited", async () => {
    const { fake, attempt } = await world()
    fake.failNext("GET", "/_matrix/client/v3/account/whoami", {
      status: 429,
      body: { errcode: "M_LIMIT_EXCEEDED", error: "Too many requests", retry_after_ms: 5000 },
      headers: { "retry-after": "5" },
    })
    expect(await attempt()).toMatchObject({
      connected: false,
      reason: {
        en: "The Matrix homeserver is busy. Try again in 5 seconds.",
        ja: "Matrix のホームサーバーが混んでいます。5 秒待ってから試してください。",
      },
    })
  })

  it("declares the homeserver field, the token field and the bearer header", async () => {
    const { provider } = await world()
    expect({
      id: provider.id,
      kind: provider.kind,
      name: provider.name,
      guide: provider.guide,
      server: provider.server,
      fields: provider.fields,
      http: provider.http,
    }).toEqual({
      id: "matrix",
      kind: "credential",
      name: "Matrix",
      guide: undefined,
      server: {
        kind: "asked",
        label: { en: "Homeserver URL", ja: "ホームサーバーの URL" },
        help: {
          en: "The address your client signs in to, for example https://matrix.example.org.",
          ja: "クライアントがサインインするホームサーバーのアドレスです（例: https://matrix.example.org）。",
        },
        example: "https://matrix.example.org",
      },
      fields: [
        {
          key: "access-token",
          kind: "secret",
          label: { en: "Access token", ja: "アクセストークン" },
          help: {
            en: "In Element, copy it from Settings → Help & About → Access Token. It is not your password. A token can expire, and then you need to copy a new one.",
            ja: "Element の「設定 → ヘルプと概要 → アクセストークン」からコピーします。パスワードではありません。トークンは期限切れになることがあり、そのときは新しいトークンをコピーし直します。",
          },
          maxLength: 4096,
        },
      ],
      http: { secret: "access-token", authorization: { kind: "bearer" }, rejected: [401] },
    })
  })
})
