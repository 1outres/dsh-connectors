import { describe, expect, it } from "vitest"
import { linearProvider } from "../../src/linear/host/provider"
import { ANN, ANN_KEY, BOB, BOB_KEY, ORG } from "./support/fake-linear"
import { linearSetup } from "./support/setup"

const hostOf = (url: string) => new URL(url).host

describe("connecting a Linear account with a personal API key", () => {
  it("checks the key with viewer and names the account with its organization", async () => {
    const setup = await linearSetup()
    const view = await setup.connect()
    const host = hostOf(setup.fake.url)
    expect(view).toMatchObject({
      provider: "linear",
      method: "credential",
      label: `${ANN.name} (${ORG.name}) (${host})`,
      server: setup.fake.url,
      account: { subject: ANN.id, email: ANN.email, name: ANN.name },
      status: "active",
    })
    const checks = setup.fake.calls("Viewer")
    expect(checks).toHaveLength(1)
    const [check] = checks
    expect(check?.query).toContain("organization")
    expect(check?.variables).toEqual({})
    expect(check?.headers.authorization).toBe(ANN_KEY)
    expect(check?.headers.accept).toBe("application/json")
    expect(check?.headers["content-type"]).toBe("application/json")
    expect(JSON.stringify([setup.panel.snapshot(), setup.log])).not.toContain(ANN_KEY)
  })

  it("lets Bob connect with his own key", async () => {
    const setup = await linearSetup()
    const view = await setup.connect(BOB_KEY)
    expect(view.account).toMatchObject({ subject: BOB.id, email: BOB.email, name: BOB.name })
    expect(setup.fake.calls("Viewer")[0]?.headers.authorization).toBe(BOB_KEY)
  })

  it("says so when Linear does not accept the key", async () => {
    const setup = await linearSetup()
    const wrong = `lin_api_${"x".repeat(40)}`
    expect(await setup.attempt(wrong)).toEqual({
      connected: false,
      reason: {
        en: "Linear did not accept the key. Check that it is a personal API key and has not been revoked.",
        ja: "Linear がキーを受け付けませんでした。個人用の API キーか、取り消されていないかを確かめてください。",
      },
    })
    expect(JSON.stringify(await setup.attempt(wrong))).not.toContain(wrong)
    expect(setup.connectionStore.list()).toEqual([])
  })

  it("says when the key cannot read its account", async () => {
    const setup = await linearSetup()
    setup.fake.fail("Viewer", {
      status: 403,
      errors: [
        {
          message: "Forbidden",
          extensions: { type: "forbidden", code: "FORBIDDEN" },
        },
      ],
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "Linear refused the key: Forbidden.",
        ja: "Linear がキーを断りました（Forbidden）。",
      },
    })
  })

  it("says when Linear is busy", async () => {
    const setup = await linearSetup()
    setup.fake.fail("Viewer", {
      status: 429,
      headers: { "retry-after": "30" },
      errors: [
        {
          message: "Too many requests",
          extensions: { type: "ratelimited", code: "RATELIMITED" },
        },
      ],
    })
    expect(await setup.attempt()).toEqual({
      connected: false,
      reason: {
        en: "Linear is busy: Too many requests. Try again later.",
        ja: "Linear が混んでいます（Too many requests）。少し待ってから試してください。",
      },
    })
  })

  it("declares the fixed GraphQL endpoint, the key field and the raw Authorization header", () => {
    const provider = linearProvider()
    expect({
      id: provider.id,
      name: provider.name,
      kind: provider.kind,
      guide: provider.guide,
      server: provider.server,
      fields: provider.fields,
      http: provider.http,
    }).toEqual({
      id: "linear",
      name: "Linear",
      kind: "credential",
      guide: "https://linear.app/docs/api-and-webhooks",
      server: { kind: "fixed", url: "https://api.linear.app/graphql" },
      fields: [
        {
          key: "api-key",
          kind: "secret",
          label: { en: "API key", ja: "API キー" },
          help: {
            en: "Make it in Linear: Settings → Security & access → Personal API keys. Give it Read and Write, or limit it to the teams this connector needs.",
            ja: "Linear の「Settings → Security & access → Personal API keys」で作ります。Read と Write の権限を付けます。必要なチームだけに制限してもよいです。",
          },
          maxLength: 128,
        },
      ],
      http: {
        secret: "api-key",
        authorization: { kind: "header", name: "Authorization" },
        rejected: [401],
      },
    })
  })

  it("keeps the suggested label within the connection label limit", async () => {
    const setup = await linearSetup()
    const name = "A".repeat(60)
    const id = "user-long"
    setup.fake.users.set(id, {
      id,
      name,
      email: "long@example.com",
      displayName: "long",
      active: true,
      isAssignable: true,
      isMentionable: true,
      guest: false,
      url: "https://linear.app/acme/profiles/long",
    })
    const key = `lin_api_${"l".repeat(40)}`
    setup.fake.keys.set(key, id)
    const view = await setup.connect(key)
    const suffix = ` (${hostOf(setup.fake.url)})`
    expect(view.label.endsWith(suffix)).toBe(true)
    const suggested = view.label.slice(0, -suffix.length)
    expect(suggested).toHaveLength(43)
    expect(suggested.endsWith("…")).toBe(true)
  })
})
