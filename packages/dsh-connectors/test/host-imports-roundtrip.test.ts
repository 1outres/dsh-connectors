import { describe, expect, it } from "vitest"
import type { OAuthFetch } from "../src/host/accounts/oauth"
import { catalogSource } from "../src/host/catalog-source"
import { fakeOAuthProvider } from "./support/accounts"
import { connector, emptyValues, hubFixture, target, targetKind } from "./support/hub"

describe("the imported records", () => {
  it("are used through resolution, the gateway and the accounts API", async () => {
    const requests: { readonly url: string; readonly form: Record<string, string> }[] = []
    const oauthFetch: OAuthFetch = async (url, init) => {
      requests.push({
        url,
        form: Object.fromEntries(new URLSearchParams(init.body)),
      })
      return {
        status: 200,
        text: async () =>
          JSON.stringify({
            access_token: "access-1",
            expires_in: 3600,
            refresh_token: "refresh-2",
            scope: "mail.read",
          }),
      }
    }
    const fixture = hubFixture({ now: () => 1000, oauthFetch })
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(
      connector("inbox", { accounts: { kind: "oauth", provider: "acme", scopes: ["mail.read"] } }),
    )
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    const bot = target("bot-1")
    fixture.hub.registerTargetKind(targetKind({ id: "bot", targets: [bot] }))

    const client = await fixture.hub.imports.client({
      provider: "acme",
      clientId: "client-id",
      authMethod: "client_secret_post",
      clientSecret: "s3cret",
      updatedAt: 500,
    })
    if (!client.ok) throw new Error(JSON.stringify(client.refusal))
    const connection = await fixture.hub.imports.connection({
      id: "conn-old",
      provider: "acme",
      method: "oauth",
      services: ["inbox"],
      label: "Old work",
      account: { subject: "u1", email: "ann@acme.test", name: "Ann" },
      status: "active",
      createdAt: 10,
      authorizedAt: 11,
      issuer: "https://as.test/token",
      grantedScopes: ["mail.read"],
      grant: {
        version: 1,
        refreshToken: "refresh-1",
        scopes: ["mail.read"],
        subject: "u1",
        email: "ann@acme.test",
      },
    })
    if (!connection.ok) throw new Error(JSON.stringify(connection.refusal))
    const entry = await fixture.hub.imports.entry({
      source: { id: "catalog", input: { connector: "inbox" } },
      scope: { kind: "global" },
      base: emptyValues({ accounts: ["conn-old"] }),
      initially: { bot: false },
      createdAt: 400,
      overrides: [
        {
          target: bot,
          override: {
            enabled: true,
            accounts: ["conn-old"],
            permissions: { search: { permission: "allow" } },
          },
        },
      ],
    })
    if (!entry.ok) throw new Error(JSON.stringify(entry.refusal))

    const resolved = fixture.hub.entries.resolve(bot).entries
    expect(resolved).toHaveLength(1)
    expect(resolved[0]?.entry).toMatchObject({ id: entry.entry.id, connector: "inbox" })
    expect(resolved[0]?.active).toBe(true)
    expect(resolved[0]?.switch).toEqual({ on: true, overridden: true })
    expect(resolved[0]?.values.accounts).toEqual(["conn-old"])
    expect(resolved[0]?.values.permissions).toEqual({ search: "allow" })

    const snapshot = fixture.hub.accounts.snapshot()
    expect(snapshot.connections).toEqual([connection.connection])
    expect(snapshot.providers.find((provider) => provider.id === "acme")?.method).toMatchObject({
      kind: "oauth",
      client: { kind: "configured", clientId: "client-id", secretSet: true, configured: true },
    })

    const opened = await fixture.runtime.connections.gateway.open(
      "conn-old",
      { kind: "oauth", provider: "acme", scopes: ["mail.read"] },
      new AbortController().signal,
    )
    if (!opened.ok) throw new Error(opened.reason.en)
    expect(opened.connection.info.id).toBe("conn-old")
    const access = opened.connection.access as {
      token(options?: { readonly refresh?: boolean }): Promise<string>
    }
    expect(await access.token({ refresh: true })).toBe("access-1")
    expect(requests).toEqual([
      {
        url: "https://as.test/token",
        form: expect.objectContaining({
          grant_type: "refresh_token",
          refresh_token: "refresh-1",
          client_id: "client-id",
          client_secret: "s3cret",
        }),
      },
    ])
    expect(fixture.credentials.records.get("connector-hub/connection-conn-old")).toMatchObject({
      payload: { refreshToken: "refresh-2" },
    })
    await opened.release()
    await fixture.close()
  })
})
