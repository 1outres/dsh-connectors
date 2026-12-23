import { describe, expect, it } from "vitest"
import type {
  ConnectionImportResult,
  ImportedConnection,
  ImportedCredentialConnection,
  ImportedManagedConnection,
  ImportedOAuthConnection,
  ImportedSecretConnection,
} from "../src/contract"
import {
  fakeCredentialProvider,
  fakeManagedProvider,
  fakeOAuthProvider,
  fakeSecretProvider,
  memoryCredentials,
} from "./support/accounts"
import { hubFixture } from "./support/hub"

const refusal = (result: ConnectionImportResult) => {
  if (result.ok) throw new Error("the import was expected to be refused")
  return result.refusal
}

const common = {
  id: "conn-1",
  provider: "acme",
  services: ["inbox"],
  label: "Work",
  account: { subject: "u1", email: "ann@acme.test", name: "Ann" },
  status: "active" as const,
  createdAt: 10,
  authorizedAt: 11,
}

const grant = {
  version: 1 as const,
  refreshToken: "refresh-1",
  scopes: ["mail.read"],
  subject: "u1",
  email: "ann@acme.test",
}

const oauth = (over: Partial<ImportedOAuthConnection> = {}): ImportedOAuthConnection => ({
  ...common,
  method: "oauth",
  issuer: "https://as.test/token",
  grantedScopes: ["mail.read"],
  grant,
  ...over,
})

const credential = (
  over: Partial<ImportedCredentialConnection> = {},
): ImportedCredentialConnection => ({
  ...common,
  provider: "notes",
  services: ["notes"],
  method: "credential",
  server: "https://notes.test",
  parameters: { workspace: "team" },
  secrets: { "api-key": "key-ann1" },
  ...over,
})

const secret = (over: Partial<ImportedSecretConnection> = {}): ImportedSecretConnection => ({
  ...common,
  provider: "mcp-demo",
  services: ["demo"],
  label: "work",
  account: { subject: "conn-1", name: "work" },
  method: "secret",
  secrets: { TOKEN: "abc", TEAM: "one" },
  ...over,
})

const managed = (over: Partial<ImportedManagedConnection> = {}): ImportedManagedConnection => ({
  ...common,
  provider: "proton",
  services: ["pmail"],
  method: "managed",
  reference: { bridgeUserId: "b1" },
  ...over,
})

describe("imports.connection", () => {
  it("imports an OAuth account with its grant secret", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    const result = await fixture.hub.imports.connection(oauth())
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.connection).toEqual({
      ...common,
      method: "oauth",
      grantedScopes: ["mail.read"],
    })
    expect(fixture.hub.accounts.connections()).toEqual([result.connection])
    expect(fixture.connectionRecords.get("conn-1")).toEqual({
      ...common,
      authority: {
        kind: "oauth",
        issuer: "https://as.test/token",
        grantedScopes: ["mail.read"],
      },
    })
    expect(fixture.credentials.records.get("connector-hub/connection-conn-1")).toEqual({
      kind: "grant",
      payload: grant,
    })
    await fixture.close()
  })

  it("imports a credential account with its field values and opens it", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeCredentialProvider())
    const result = await fixture.hub.imports.connection(credential())
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.connection).toEqual({
      ...common,
      provider: "notes",
      services: ["notes"],
      method: "credential",
      server: "https://notes.test",
      parameters: { workspace: "team" },
    })
    expect(fixture.connectionRecords.get("conn-1")).toMatchObject({
      authority: {
        kind: "credential",
        server: "https://notes.test",
        parameters: { workspace: "team" },
      },
    })
    expect(fixture.credentials.records.get("connector-hub/credential-conn-1")).toEqual({
      kind: "grant",
      payload: { version: 1, secrets: { "api-key": "key-ann1" } },
    })
    const opened = await fixture.runtime.connections.gateway.open(
      "conn-1",
      { kind: "credential", provider: "notes" },
      new AbortController().signal,
    )
    if (!opened.ok) throw new Error(opened.reason.en)
    expect(opened.connection.info.id).toBe("conn-1")
    await opened.release()
    await fixture.close()
  })

  it("imports a secret account and opens it with its values", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(
      fakeSecretProvider({ open: ({ values }) => ({ values }) }),
    )
    const result = await fixture.hub.imports.connection(secret())
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.connection).toEqual({
      ...common,
      provider: "mcp-demo",
      services: ["demo"],
      label: "work",
      account: { subject: "conn-1", name: "work" },
      method: "secret",
    })
    expect(fixture.connectionRecords.get("conn-1")).toMatchObject({
      authority: { kind: "secret" },
    })
    expect(fixture.credentials.records.get("connector-hub/secret-conn-1")).toEqual({
      kind: "grant",
      payload: { version: 1, secrets: { TOKEN: "abc", TEAM: "one" } },
    })
    const rule = { kind: "secret", provider: "mcp-demo" } as const
    expect(fixture.runtime.connections.gateway.usable(rule, ["conn-1", "missing"])).toEqual([
      "conn-1",
    ])
    const opened = await fixture.runtime.connections.gateway.open(
      "conn-1",
      rule,
      new AbortController().signal,
    )
    if (!opened.ok) throw new Error(opened.reason.en)
    const access = opened.connection.access as {
      values: Readonly<Record<string, { length: number }>>
    }
    expect(Object.keys(access.values)).toEqual(["TOKEN", "TEAM"])
    expect(access.values.TOKEN?.length).toBe(3)
    await opened.release()
    await fixture.close()
  })

  it("imports a managed account with its reference and no secret", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeManagedProvider())
    const result = await fixture.hub.imports.connection(managed())
    if (!result.ok) throw new Error(JSON.stringify(result.refusal))
    expect(result.connection).toEqual({
      ...common,
      provider: "proton",
      services: ["pmail"],
      method: "managed",
    })
    expect(fixture.connectionRecords.get("conn-1")).toMatchObject({
      authority: { kind: "managed", reference: { bridgeUserId: "b1" } },
    })
    expect([...fixture.credentials.records.keys()]).toEqual([])
    const opened = await fixture.runtime.connections.gateway.open(
      "conn-1",
      { kind: "managed", provider: "proton" },
      new AbortController().signal,
    )
    if (!opened.ok) throw new Error(opened.reason.en)
    expect(opened.connection.info.id).toBe("conn-1")
    await opened.release()
    await fixture.close()
  })

  it("refuses a connection id that already exists", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    fixture.runtime.connections.providers.register(fakeSecretProvider())
    const first = await fixture.hub.imports.connection(oauth())
    if (!first.ok) throw new Error(JSON.stringify(first.refusal))
    const result = await fixture.hub.imports.connection(
      secret({ id: "conn-1", account: { subject: "conn-1", name: "work" } }),
    )
    expect(refusal(result)).toEqual({ kind: "id-exists", id: "conn-1" })
    expect(fixture.hub.accounts.connections()).toEqual([first.connection])
    expect(fixture.connectionRecords.size).toBe(1)
    expect(fixture.credentials.records.get("connector-hub/connection-conn-1")).toBeDefined()
    await fixture.close()
  })

  it("refuses a provider that is not registered yet", async () => {
    const fixture = hubFixture()
    const result = await fixture.hub.imports.connection(oauth())
    expect(refusal(result)).toEqual({ kind: "provider-missing", provider: "acme" })
    expect(fixture.connectionRecords.size).toBe(0)
    expect(fixture.credentials.records.size).toBe(0)
    await fixture.close()
  })

  it("refuses a method that differs from the registered provider kind", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    const result = await fixture.hub.imports.connection(secret({ provider: "acme" }))
    expect(refusal(result)).toEqual({
      kind: "provider-kind",
      provider: "acme",
      registered: "oauth",
      imported: "secret",
    })
    expect(fixture.connectionRecords.size).toBe(0)
    expect(fixture.credentials.records.size).toBe(0)
    await fixture.close()
  })

  it("refuses malformed payloads for each method without writing", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    fixture.runtime.connections.providers.register(fakeCredentialProvider())
    fixture.runtime.connections.providers.register(fakeSecretProvider())
    fixture.runtime.connections.providers.register(fakeManagedProvider())
    const cases: readonly ImportedConnection[] = [
      oauth({ id: "Bad" }),
      oauth({ label: "" }),
      oauth({ issuer: "" }),
      oauth({ createdAt: -1 }),
      oauth({ status: "wrong" as never }),
      oauth({ grant: { ...grant, version: 2 as never } }),
      oauth({ grant: { ...grant, refreshToken: "" } }),
      oauth({ grant: { ...grant, scopes: "mail.read" as never } }),
      credential({ server: "https://notes.test/" }),
      credential({ parameters: { missing: "x" } }),
      credential({ secrets: { "missing-key": "x" } }),
      credential({ secrets: { "api-key": "wrong" } }),
      credential({ secrets: { "api-key": 5 as never } }),
      secret({ secrets: { TOKEN: "", TEAM: "one" } }),
      secret({ secrets: { TOKEN: "abc" } }),
      secret({ secrets: { TOKEN: "abc", TEAM: "one", EXTRA: "x" } }),
      managed({ reference: "x".repeat(2049) }),
    ]
    for (const item of cases) {
      expect(refusal(await fixture.hub.imports.connection(item))).toMatchObject({
        kind: "invalid",
      })
    }
    expect(fixture.connectionRecords.size).toBe(0)
    expect(fixture.credentials.records.size).toBe(0)
    await fixture.close()
  })

  it("writes no record when the secret cannot be written first", async () => {
    const records = memoryCredentials()
    const failing = {
      ...records,
      async modifyRecord(): Promise<unknown> {
        throw new Error("the vault is not ready")
      },
    }
    const fixture = hubFixture({ credentialRecords: failing })
    fixture.runtime.connections.providers.register(fakeOAuthProvider())
    await expect(fixture.hub.imports.connection(oauth())).rejects.toThrow("the vault is not ready")
    expect(fixture.connectionRecords.size).toBe(0)
    await fixture.close()
  })

  it("writes the secret files of connections and keeps existing ones", async () => {
    const fixture = hubFixture()
    fixture.runtime.connections.providers.register(fakeCredentialProvider())
    fixture.runtime.connections.providers.register(fakeSecretProvider())
    const first = await fixture.hub.imports.connection(credential())
    const second = await fixture.hub.imports.connection(
      secret({ id: "conn-2", account: { subject: "conn-2", name: "work" } }),
    )
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    expect(fixture.credentials.records.get("connector-hub/credential-conn-1")).toBeDefined()
    expect(fixture.credentials.records.get("connector-hub/secret-conn-2")).toBeDefined()
    await fixture.close()
  })
})
