import { describe, expect, it } from "vitest"
import { notionProvider } from "../../src/notion/host/provider"
import { NOTION_BOT, NOTION_KEY, NOTION_VERSION, PAT_KEY } from "./support/fake-notion"
import { notionSetup } from "./support/setup"

describe("connecting a Notion account with an internal connection token", () => {
  it("checks the token with users/me and names the account by workspace and bot", async () => {
    const setup = await notionSetup()
    const view = await setup.connect()
    const port = new URL(setup.fake.url).port
    expect(view).toMatchObject({
      provider: "notion",
      method: "credential",
      label: `${NOTION_BOT.workspaceName} / ${NOTION_BOT.name} (127.0.0.1:${port})`,
      account: { subject: NOTION_BOT.id, name: NOTION_BOT.name },
      status: "active",
    })
    const [check] = setup.fake.calls("/v1/users/me")
    expect(check?.method).toBe("GET")
    expect(check?.headers.authorization).toBe(`Bearer ${NOTION_KEY}`)
    expect(check?.headers["notion-version"]).toBe(NOTION_VERSION)
    expect(check?.headers["content-type"]).toBeUndefined()
    expect(JSON.stringify([setup.panel.snapshot(), setup.log])).not.toContain(NOTION_KEY)
  })

  it("says so when Notion does not accept the token", async () => {
    const setup = await notionSetup()
    const wrong = "ntn_not_a_real_token_000000000000000000000000"
    expect(await setup.attempt(wrong)).toEqual({
      connected: false,
      reason: {
        en: "Notion did not accept the token: API token is invalid.",
        ja: "Notion がトークンを受け付けませんでした（API token is invalid.）。",
      },
    })
    expect(JSON.stringify(await setup.attempt(wrong))).not.toContain(wrong)
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("refuses a personal access token whose bot is owned by a person", async () => {
    const setup = await notionSetup()
    setup.fake.state.ownerType = "user"
    expect(await setup.attempt(PAT_KEY)).toEqual({
      connected: false,
      reason: {
        en: "This token is not for an internal Notion connection. Make an internal connection, copy its API token, and enter it instead.",
        ja: "このトークンは Notion の内部接続のものではありません。内部接続を作って API トークンをコピーし、入れ直してください。",
      },
    })
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("says so when users/me fails", async () => {
    const setup = await notionSetup()
    setup.fake.fail("/v1/users/me", {
      status: 503,
      code: "service_unavailable",
      message: "Notion is busy.",
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "Notion could not check the token (HTTP 503: Notion is busy.).",
        ja: "Notion がトークンを確かめられませんでした（HTTP 503、Notion is busy.）。",
      },
    })
  })

  it("declares the fixed Notion server, the token field and the bearer header", () => {
    const provider = notionProvider()
    expect(provider.kind).toBe("credential")
    expect(provider.id).toBe("notion")
    expect(provider.name).toBe("Notion")
    expect(provider.server).toEqual({ kind: "fixed", url: "https://api.notion.com" })
    expect(provider.guide).toBe(
      "https://developers.notion.com/guides/connections-and-tokens/internal-connections",
    )
    expect(provider.fields).toEqual([
      {
        key: "api-token",
        kind: "secret",
        label: { en: "API token", ja: "API トークン" },
        help: expect.objectContaining({
          en: expect.stringContaining("New connection"),
          ja: expect.stringContaining("New connection"),
        }),
        maxLength: 512,
      },
    ])
    expect(provider.fields[0]?.pattern).toBeUndefined()
    expect(provider.http).toEqual({
      secret: "api-token",
      authorization: { kind: "bearer" },
      rejected: [401],
    })
  })
})
