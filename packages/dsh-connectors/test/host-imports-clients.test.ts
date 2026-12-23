import { describe, expect, it } from "vitest"
import type { ClientImportResult, ImportedClient } from "../src/contract"
import { fakeCredentialProvider, fakeOAuthProvider, memoryCredentials } from "./support/accounts"
import { hubFixture } from "./support/hub"

const refusal = (result: ClientImportResult) => {
  if (result.ok) throw new Error("the import was expected to be refused")
  return result.refusal
}

const registeredProvider = () =>
  fakeOAuthProvider({
    id: "dynamic",
    name: "Dynamic",
    client: {
      kind: "registered",
      async register() {
        return {
          clientId: "registered-id",
          clientSecret: "registered-secret",
          tokenEndpointAuthMethod: "client_secret_post",
        }
      },
    },
  })

const imported = (over: Partial<ImportedClient> = {}): ImportedClient => ({
  provider: "acme",
  clientId: "id",
  authMethod: "client_secret_post",
  clientSecret: "s3cret",
  updatedAt: 555,
  ...over,
})

describe("imports.client", () => {
  it("imports a configured client with its secret", async () => {
    const fixture = hubFixture({ now: () => 1234 })
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    let calls = 0
    const off = fixture.hub.accounts.subscribe(() => {
      calls++
    })
    const result = await fixture.hub.imports.client(imported())
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.client).toEqual({
      kind: "configured",
      clientId: "id",
      secretSet: true,
      configured: true,
    })
    expect(fixture.clientRecords.get("acme")).toEqual({
      provider: "acme",
      clientId: "id",
      authMethod: "client_secret_post",
      updatedAt: 555,
    })
    expect(fixture.credentials.records.get("connector-hub/oauth-client-acme")).toEqual({
      kind: "grant",
      payload: { version: 1, clientSecret: "s3cret" },
    })
    expect(
      fixture.hub.accounts.providers().find((provider) => provider.id === "acme")?.method,
    ).toMatchObject({
      kind: "oauth",
      client: { kind: "configured", clientId: "id", secretSet: true, configured: true },
    })
    expect(calls).toBeGreaterThan(0)
    off()
    await fixture.close()
  })

  it("imports a dynamically registered client that authenticates with no secret", async () => {
    const fixture = hubFixture({ now: () => 1234 })
    fixture.runtime.connections.providers.register(registeredProvider())
    const result = await fixture.hub.imports.client({
      provider: "dynamic",
      clientId: "registered-id",
      authMethod: "none",
    })
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.client).toEqual({
      kind: "registered",
      clientId: "registered-id",
      secretSet: false,
      configured: true,
    })
    expect(fixture.clientRecords.get("dynamic")).toEqual({
      provider: "dynamic",
      clientId: "registered-id",
      authMethod: "none",
      updatedAt: 1234,
    })
    expect(fixture.credentials.records.has("connector-hub/oauth-client-dynamic")).toBe(false)
    await fixture.close()
  })

  it("keeps an imported client without a secret and without an auth method", async () => {
    const fixture = hubFixture({ now: () => 1234 })
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    const result = await fixture.hub.imports.client({
      provider: "acme",
      clientId: "id",
      updatedAt: 600,
    })
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.client).toEqual({
      kind: "configured",
      clientId: "id",
      secretSet: false,
      configured: false,
    })
    expect(fixture.clientRecords.get("acme")).toEqual({
      provider: "acme",
      clientId: "id",
      updatedAt: 600,
    })
    expect(fixture.credentials.records.size).toBe(0)
    await fixture.close()
  })

  it("refuses a provider that is not registered or does not sign in with OAuth", async () => {
    const fixture = hubFixture()
    expect(
      refusal(
        await fixture.hub.imports.client({
          provider: "missing",
          clientId: "id",
          clientSecret: "s",
        }),
      ),
    ).toEqual({ kind: "provider-missing", provider: "missing" })
    fixture.runtime.connections.providers.register(fakeCredentialProvider())
    expect(
      refusal(
        await fixture.hub.imports.client({ provider: "notes", clientId: "id", clientSecret: "s" }),
      ),
    ).toEqual({ kind: "provider-kind", provider: "notes", registered: "credential" })
    expect(fixture.clientRecords.size).toBe(0)
    expect(fixture.credentials.records.size).toBe(0)
    await fixture.close()
  })

  it("refuses an existing client and keeps it unchanged", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    const first = await fixture.hub.imports.client(imported())
    if (!first.ok) throw new Error(JSON.stringify(first.refusal))
    const result = await fixture.hub.imports.client(
      imported({ clientId: "other", clientSecret: "other-secret", updatedAt: 999 }),
    )
    expect(refusal(result)).toEqual({ kind: "client-exists", provider: "acme" })
    expect(fixture.clientRecords.get("acme")?.clientId).toBe("id")
    expect(fixture.credentials.records.get("connector-hub/oauth-client-acme")).toEqual({
      kind: "grant",
      payload: { version: 1, clientSecret: "s3cret" },
    })
    await fixture.close()
  })

  it("refuses malformed client fields and secrets without writing", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    const cases: readonly ImportedClient[] = [
      imported({ clientId: "" }),
      imported({ clientId: "has space" }),
      imported({ clientId: "x".repeat(513) }),
      imported({ clientSecret: "" }),
      imported({ clientSecret: "has space" }),
      imported({ clientSecret: "x".repeat(513) }),
      imported({ authMethod: "none", clientSecret: "s3cret" }),
      imported({ authMethod: "wrong" as never }),
      imported({ updatedAt: -1 }),
    ]
    for (const item of cases) {
      expect(refusal(await fixture.hub.imports.client(item))).toMatchObject({ kind: "invalid" })
    }
    expect(fixture.clientRecords.size).toBe(0)
    expect(fixture.credentials.records.size).toBe(0)
    await fixture.close()
  })

  it("writes no client when its secret cannot be written first", async () => {
    const records = memoryCredentials()
    const failing = {
      ...records,
      async modifyRecord(): Promise<unknown> {
        throw new Error("the vault is not ready")
      },
    }
    const fixture = hubFixture({ credentialRecords: failing })
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    await expect(fixture.hub.imports.client(imported())).rejects.toThrow("the vault is not ready")
    expect(fixture.clientRecords.size).toBe(0)
    await fixture.close()
  })
})
