import { describe, expect, it } from "vitest"
import { lettucemeetSetup } from "./support/setup"

describe("the LettuceMeet account provider", () => {
  it("checks the session token with currentUser and names the account", async () => {
    const setup = await lettucemeetSetup()
    const view = await setup.ready()
    const port = new URL(setup.fake.url).port
    expect(view).toMatchObject({
      provider: "lettucemeet",
      method: "credential",
      label: `Alice (127.0.0.1:${port})`,
      server: setup.fake.url,
      account: {
        subject: "user-owner",
        email: "alice@example.com",
        name: "Alice",
      },
      status: "active",
    })
    const call = setup.fake.calls.at(-1)
    expect(call?.operationName).toBe("LettuceMeetMe")
    expect(call?.authorization).toBe(`Bearer ${setup.fake.token}`)
    expect(JSON.stringify([setup.panel.snapshot(), setup.log])).not.toContain(setup.fake.token)
  })

  it("declares a fixed LettuceMeet server and one secret field", () => {
    const setup = lettucemeetSetup()
    return setup.then((resolved) => {
      expect(resolved.provider.server).toEqual({
        kind: "fixed",
        url: "https://api.lettucemeet.com",
      })
      expect(resolved.provider.http).toEqual({
        secret: "session-token",
        authorization: { kind: "bearer" },
        rejected: [401],
      })
      expect(resolved.provider.fields[0]).toMatchObject({
        key: "session-token",
        kind: "secret",
        maxLength: 4096,
      })
      const help = resolved.provider.fields[0]?.help
      expect(help?.en).toContain("401")
      expect(help?.en).toContain("expire")
      expect(help?.ja).toContain("401")
    })
  })

  it("refuses a token that LettuceMeet rejects", async () => {
    const setup = await lettucemeetSetup()
    const result = await setup.attempt("not-a-real-token")
    expect(result).toEqual({
      connected: false,
      reason: {
        en: "LettuceMeet did not accept the session token. Sign in at lettucemeet.com again and copy a new token.",
        ja: "LettuceMeet がセッショントークンを受け付けませんでした。lettucemeet.com にサインインし直して、新しいトークンをコピーしてください。",
      },
    })
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("refuses when currentUser is null", async () => {
    const setup = await lettucemeetSetup()
    setup.fake.failNext("LettuceMeetMe", {
      status: 200,
      body: { data: { currentUser: null } },
    })
    const result = await setup.attempt()
    expect(result.connected).toBe(false)
    if (!result.connected) expect(result.reason?.en).toContain("did not accept")
    expect(setup.connectionStore.list()).toEqual([])
  })
})
