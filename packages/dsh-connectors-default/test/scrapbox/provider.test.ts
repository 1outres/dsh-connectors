import { describe, expect, it } from "vitest"
import { scrapboxProvider } from "../../src/scrapbox/host/provider"
import { ANN, ANN_PAT, ODD_PAT } from "./support/fake-cosense"
import { providerSetup } from "./support/setup"

const NOT_ACCEPTED = {
  en: "Cosense did not accept the token. Make a new Personal Access Token and connect again.",
  ja: "Cosense がトークンを受け付けませんでした。新しい Personal Access Token を作って、もう一度接続してください。",
}

describe("connecting a Cosense account with a Personal Access Token", () => {
  it("describes the server and the token without a strict token pattern", () => {
    const provider = scrapboxProvider()
    expect(provider).toMatchObject({
      id: "scrapbox",
      kind: "credential",
      name: "Cosense",
      guide: "https://scrapbox.io/help/Personal_Access_Token",
      server: {
        kind: "asked",
        label: { en: "Cosense URL", ja: "Cosense の URL" },
        help: {
          en: "The address you open Cosense at, without /api or a project name. The form starts with https://scrapbox.io for the cloud service.",
          ja: "Cosense を開くときのアドレスです。/api とプロジェクト名は付けません。クラウドでは最初に https://scrapbox.io が入っています。",
        },
        example: "https://scrapbox.io",
        default: "https://scrapbox.io",
      },
      http: {
        secret: "pat",
        authorization: { kind: "header", name: "x-personal-access-token" },
        rejected: [401],
      },
    })
    expect(provider.fields).toEqual([
      {
        key: "pat",
        kind: "secret",
        label: { en: "Personal Access Token", ja: "Personal Access Token" },
        help: {
          en: "Make it in Cosense: User settings → Personal access tokens. The token can see every project your account can see and edit pages through the AI edit API.",
          ja: "Cosense の「ユーザー設定 → Personal access tokens」で作ります。トークンは、アカウントが見られるプロジェクトをすべて読み、AI 編集 API でページを編集できます。",
        },
        maxLength: 512,
      },
    ])
    expect(provider.fields[0]).not.toHaveProperty("pattern")
  })

  it("checks the token with users/me and names the account by its user id", async () => {
    const setup = await providerSetup()
    const view = await setup.connect()
    const port = new URL(setup.fake.url).port
    expect(view).toMatchObject({
      provider: "scrapbox",
      method: "credential",
      label: `Ann (127.0.0.1:${port})`,
      server: setup.fake.url,
      account: { subject: ANN.id, email: ANN.email, name: ANN.displayName },
      status: "active",
    })
    const checks = setup.fake.calls("/api/users/me")
    expect(checks).toHaveLength(1)
    const [check] = checks
    expect(check?.method).toBe("GET")
    expect(check?.query).toEqual({})
    expect(check?.headers["x-personal-access-token"]).toBe(ANN_PAT)
    expect(check?.headers.accept).toBe("application/json")
    expect(check?.headers["content-type"]).toBeUndefined()
    expect(JSON.stringify([setup.panel.snapshot(), setup.log])).not.toContain(ANN_PAT)
  })

  it("accepts a token that does not look like a PAT and lets users/me decide", async () => {
    const setup = await providerSetup()
    const view = await setup.connect(ODD_PAT)
    expect(view).toMatchObject({
      account: { subject: ANN.id, name: ANN.displayName },
      status: "active",
    })
    expect(setup.fake.calls("/api/users/me")[0]?.headers["x-personal-access-token"]).toBe(ODD_PAT)
  })

  it("keeps working under a subdirectory of the server", async () => {
    const setup = await providerSetup({ base: "/cosense" })
    const view = await setup.connect()
    expect(view).toMatchObject({
      server: setup.fake.url,
      account: { subject: ANN.id },
      status: "active",
    })
    expect(setup.fake.calls("/api/users/me")).toHaveLength(1)
    expect(setup.fake.url.endsWith("/cosense")).toBe(true)
  })

  it("says so when Cosense does not accept the token", async () => {
    const setup = await providerSetup()
    const wrong = "0".repeat(68)
    const result = await setup.attempt(wrong)
    expect(result).toEqual({ connected: false, reason: NOT_ACCEPTED })
    expect(JSON.stringify(result)).not.toContain(wrong)
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("says so when users/me answers as a guest", async () => {
    const setup = await providerSetup()
    expect(await setup.attempt("")).toEqual({ connected: false, reason: NOT_ACCEPTED })
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("says so when Cosense is busy", async () => {
    const setup = await providerSetup()
    setup.fake.fail("/api/users/me", { status: 429, body: "busy", headers: { "retry-after": "5" } })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "Cosense is busy now. Try again later.",
        ja: "Cosense が混んでいます。少し待ってから試してください。",
      },
    })
  })

  it("says so when the server has an error", async () => {
    const setup = await providerSetup()
    setup.fake.fail("/api/users/me", { status: 500, body: "boom" })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "Cosense could not check the token (HTTP 500). Try again later.",
        ja: "Cosense がトークンを確かめられませんでした（HTTP 500）。少し待ってから試してください。",
      },
    })
  })

  it("says so when the URL does not answer like Cosense", async () => {
    const setup = await providerSetup()
    setup.fake.fail("/api/users/me", {
      status: 200,
      body: "<html></html>",
      contentType: "text/html",
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "This URL did not answer like Cosense.",
        ja: "このURLは Cosense の応答を返しませんでした。",
      },
    })
  })

  it("does not follow a redirect to another origin", async () => {
    const setup = await providerSetup()
    setup.fake.fail("/api/users/me", {
      status: 302,
      headers: { location: "https://elsewhere.example.com/api/users/me" },
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "This URL redirects somewhere else. Enter the Cosense URL.",
        ja: "このURLは別の場所に転送されます。Cosense の URL を入れてください。",
      },
    })
    expect(setup.fake.calls("/api/users/me")).toHaveLength(1)
  })

  it("says so when Cosense cannot be reached", async () => {
    const setup = await providerSetup()
    expect(await setup.attempt(ANN_PAT, { server: "http://127.0.0.1:1" })).toEqual({
      connected: false,
      reason: {
        en: "Could not reach Cosense. Check the URL and the network.",
        ja: "Cosense に接続できませんでした。URL とネットワークを確かめてください。",
      },
    })
  })
})
