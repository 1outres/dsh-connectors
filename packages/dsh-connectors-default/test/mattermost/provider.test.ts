import { describe, expect, it } from "vitest"
import { mattermostProvider } from "../../src/mattermost/host/provider"
import { BOT, BOT_TOKEN } from "../fakes/fake-mattermost/index.js"
import { mattermostSetup } from "./support/setup"

describe("connecting a Mattermost account with an access token", () => {
  it("checks the token with users/me and names the account by its username", async () => {
    const setup = await mattermostSetup()
    const view = await setup.connect()
    const port = new URL(setup.fake.url).port
    expect(view).toMatchObject({
      provider: "mattermost",
      method: "credential",
      label: `bot (127.0.0.1:${port})`,
      server: setup.fake.url,
      account: { subject: BOT.id, name: "bot" },
      status: "active",
    })
    const checks = setup.fake.calls("/api/v4/users/me")
    expect(checks).toHaveLength(1)
    const [check] = checks
    expect(check?.method).toBe("GET")
    expect(check?.headers.authorization).toBe(`Bearer ${BOT_TOKEN}`)
    expect(check?.headers.accept).toBe("application/json")
    expect(JSON.stringify([setup.panel.snapshot(), setup.log])).not.toContain(BOT_TOKEN)
  })

  it("says so when Mattermost does not accept the token", async () => {
    const setup = await mattermostSetup()
    const wrong = "wrong-token"
    const result = await setup.attempt(wrong)
    expect(result).toEqual({
      connected: false,
      reason: {
        en: "Mattermost did not accept the token. It may be wrong or revoked: copy it again from Profile → Security → Personal Access Tokens, or use a bot account token. An administrator may also need to turn on personal access tokens.",
        ja: "Mattermost がトークンを受け付けませんでした。トークンが間違っているか、取り消された可能性があります。「プロフィール → セキュリティ → 個人アクセストークン」からもう一度コピーするか、ボットアカウントのトークンを使ってください。管理者が個人アクセストークンを有効にする必要がある場合もあります。",
      },
    })
    expect(JSON.stringify(result)).not.toContain(wrong)
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("says when the account may not read its own profile", async () => {
    const setup = await mattermostSetup()
    setup.fake.fail("/api/v4/users/me", {
      status: 403,
      id: "api.context.permissions.app_error",
      message: "You do not have the appropriate permissions.",
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "Mattermost refused to check the token (HTTP 403). Check the account and its roles.",
        ja: "Mattermost がトークンの確認を拒否しました（HTTP 403）。アカウントとロールを確かめてください。",
      },
    })
  })

  it("says when Mattermost is too busy to check the token", async () => {
    const setup = await mattermostSetup()
    setup.fake.fail("/api/v4/users/me", {
      status: 503,
      id: "api.context.server_busy.app_error",
      message: "The server is busy.",
      headers: { "retry-after": "7" },
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "Mattermost is busy. Try again later.",
        ja: "Mattermost が混んでいます。少し待ってから試してください。",
      },
    })
  })

  it("says when Mattermost fails to check the token", async () => {
    const setup = await mattermostSetup()
    setup.fake.fail("/api/v4/users/me", {
      status: 500,
      id: "api.context.internal_error.app_error",
      message: "Internal server error.",
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "Mattermost could not check the token (HTTP 500). Try again later.",
        ja: "Mattermost がトークンを確かめられませんでした（HTTP 500）。少し待ってから試してください。",
      },
    })
  })

  it("tells the URL to enter when the server forwards to another one", async () => {
    const setup = await mattermostSetup()
    setup.fake.fail("/api/v4/users/me", {
      status: 302,
      headers: { location: "https://chat.example.com/api/v4/users/me" },
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "This URL forwards to https://chat.example.com. Enter that URL instead.",
        ja: "このURLは https://chat.example.com に転送されます。転送先のURLを入れてください。",
      },
    })
  })

  it("says that a redirect to a sign-in page is not the Mattermost address", async () => {
    const setup = await mattermostSetup()
    const port = new URL(setup.fake.url).port
    setup.fake.fail("/api/v4/users/me", { status: 302, headers: { location: "/login" } })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: `Mattermost sent this request to http://127.0.0.1:${port}/login. That is usually a sign-in page: check that the URL is the Mattermost address.`,
        ja: `Mattermost はこの要求を http://127.0.0.1:${port}/login に送りました。ふつうはサインインのページです。URL が Mattermost のアドレスか確かめてください。`,
      },
    })
  })

  it("rejects a server older than 6.1", async () => {
    const setup = await mattermostSetup({ version: "6.0.5.123.abc.true" })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "This Mattermost server is version 6.0.5. This connector needs 6.1 or newer.",
        ja: "この Mattermost サーバーは 6.0.5 です。このコネクターには 6.1 以上が必要です。",
      },
    })
  })

  it("rejects a server that does not send its version", async () => {
    const setup = await mattermostSetup()
    setup.fake.setVersion(undefined)
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "This URL did not answer like Mattermost, or the server did not send its version. Check the URL and your proxy.",
        ja: "このURLは Mattermost の応答を返さなかったか、サーバーが版を送りませんでした。URL とプロキシを確かめてください。",
      },
    })
  })

  it("says so when the URL does not answer like Mattermost", async () => {
    const setup = await mattermostSetup()
    expect(await setup.attempt(BOT_TOKEN, { server: `${setup.fake.url}/not-mattermost` })).toEqual({
      connected: false,
      reason: {
        en: "This URL did not answer like Mattermost. Check the URL, including any subdirectory, and do not add /api/v4.",
        ja: "このURLは Mattermost の応答を返しませんでした。URL を確かめてください。サブディレクトリも見て、/api/v4 は付けないでください。",
      },
    })
  })

  it("works under a subdirectory of the server", async () => {
    const setup = await mattermostSetup({ basePath: "/chat" })
    const view = await setup.connect(BOT_TOKEN, { server: `${setup.fake.url}/chat` })
    expect(view).toMatchObject({
      server: `${setup.fake.url}/chat`,
      account: { subject: BOT.id, name: "bot" },
      status: "active",
    })
    expect(setup.fake.calls("/api/v4/users/me")).toHaveLength(1)
  })

  it("declares the Mattermost URL, the token field, the bearer header and the guide", () => {
    const provider = mattermostProvider()
    expect({
      id: provider.id,
      kind: provider.kind,
      name: provider.name,
      guide: provider.guide,
      server: provider.server,
      fields: provider.fields,
      http: provider.http,
    }).toEqual({
      id: "mattermost",
      kind: "credential",
      name: "Mattermost",
      guide: "https://docs.mattermost.com/developers/integrate/reference/personal-access-token",
      server: {
        kind: "asked",
        label: { en: "Mattermost URL", ja: "Mattermost の URL" },
        help: {
          en: "The address you open Mattermost at, without /api/v4. Include any subdirectory.",
          ja: "Mattermost を開くときのアドレスです。/api/v4 は付けません。サブディレクトリも入れます。",
        },
        example: "https://chat.example.com",
      },
      fields: [
        {
          key: "token",
          kind: "secret",
          label: { en: "Access token", ja: "アクセストークン" },
          help: {
            en: "Make it in Mattermost: Profile → Security → Personal Access Tokens, or use a bot account token. Paste the access token, not the token ID.",
            ja: "Mattermost の「プロフィール → セキュリティ → 個人アクセストークン」で作ります。ボットアカウントのアクセストークンでも使えます。トークン ID ではなく、アクセストークンを入れてください。",
          },
          maxLength: 256,
        },
      ],
      http: { secret: "token", authorization: { kind: "bearer" }, rejected: [401] },
    })
  })
})
