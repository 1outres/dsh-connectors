import { describe, expect, it } from "vitest"
import { GITHUB_GUIDE, githubProvider } from "../../src/github/host/provider"
import { BOT_CLASSIC, BOT_FINE } from "../fakes/fake-github/index"
import { githubProviderSetup } from "./support/setup"

describe("connecting a GitHub account with a personal access token", () => {
  it("accepts a classic token and shows the login", async () => {
    const setup = await githubProviderSetup()
    const view = await setup.connect(BOT_CLASSIC)
    const port = new URL(setup.fake.url).port
    expect(view).toMatchObject({
      provider: "github",
      method: "credential",
      label: `bot (127.0.0.1:${port})`,
      server: setup.fake.url,
      account: { subject: "101", email: "bot@example.com", name: "bot" },
      status: "active",
    })
    const [check] = setup.fake.calls.filter((call) => call.path === "/user")
    expect(check?.method).toBe("GET")
    expect(check?.headers.authorization).toBe(`Bearer ${BOT_CLASSIC}`)
    expect(check?.headers.accept).toBe("application/vnd.github+json")
    expect(check?.headers["x-github-api-version"]).toBe("2022-11-28")
    expect(JSON.stringify([setup.panel.snapshot(), setup.log])).not.toContain(BOT_CLASSIC)
  })

  it("accepts a fine-grained token too", async () => {
    const setup = await githubProviderSetup()
    expect(await setup.connect(BOT_FINE)).toMatchObject({
      provider: "github",
      account: { subject: "101", name: "bot" },
      status: "active",
    })
  })

  it("says so when GitHub does not accept the token", async () => {
    const setup = await githubProviderSetup()
    const result = await setup.attempt("ghp_test_wrong")
    expect(result).toEqual({
      connected: false,
      reason: {
        en: "GitHub did not accept the token. It may be wrong, expired, or revoked. Make a new token and connect it again.",
        ja: "GitHub がトークンを受け付けませんでした。間違っているか、期限が切れているか、取り消された可能性があります。新しいトークンを作って接続し直してください。",
      },
    })
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("tells the URL to enter when the server forwards to another one", async () => {
    const setup = await githubProviderSetup()
    setup.fake.failNext({
      method: "GET",
      path: "/moved/user",
      status: 301,
      headers: { location: "https://github.example.com/api/v3/user" },
    })
    expect(await setup.attempt(BOT_CLASSIC, { server: `${setup.fake.url}/moved` })).toEqual({
      connected: false,
      reason: {
        en: "This URL forwards to https://github.example.com/api/v3. Enter that URL instead.",
        ja: "このURLは https://github.example.com/api/v3 に転送されます。転送先のURLを入れてください。",
      },
    })
  })

  it("says so when the URL does not answer like GitHub", async () => {
    const setup = await githubProviderSetup()
    const result = await setup.attempt(BOT_CLASSIC, { server: `${setup.fake.url}/not-github` })
    expect(result).toEqual({
      connected: false,
      reason: {
        en: "This URL did not answer like GitHub. For github.com use https://api.github.com. For GitHub Enterprise Server use https://HOSTNAME/api/v3.",
        ja: "このURLは GitHub の応答を返しませんでした。github.com では https://api.github.com を、GitHub Enterprise Server では https://HOSTNAME/api/v3 を使ってください。",
      },
    })
  })

  it("declares the GitHub URL, the token field and the bearer header", () => {
    const provider = githubProvider({
      fetch: () => Promise.reject(new Error("no downloads here")),
      deadline: (ms) => AbortSignal.timeout(ms),
    })
    expect({
      id: provider.id,
      kind: provider.kind,
      guide: provider.guide,
      server: provider.server,
      http: provider.http,
    }).toEqual({
      id: "github",
      kind: "credential",
      guide: GITHUB_GUIDE,
      server: {
        kind: "asked",
        label: { en: "GitHub API URL", ja: "GitHub の API の URL" },
        help: {
          en: "The form starts with https://api.github.com for github.com. For GitHub Enterprise Server, change it to https://HOSTNAME/api/v3.",
          ja: "github.com では最初に https://api.github.com が入っています。GitHub Enterprise Server では https://HOSTNAME/api/v3 に変えます。",
        },
        example: "https://api.github.com",
        default: "https://api.github.com",
      },
      http: { secret: "token", authorization: { kind: "bearer" }, rejected: [401] },
    })
    const token = provider.fields.find((field) => field.key === "token")
    expect(token).toMatchObject({ kind: "secret", maxLength: 512 })
    expect(token?.pattern).toBeUndefined()
  })
})
