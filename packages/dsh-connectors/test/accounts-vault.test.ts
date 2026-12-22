import { describe, expect, it } from "vitest"
import {
  createCredentialRecords,
  createSecretValueRecords,
  wipeSecrets,
} from "../src/host/accounts/credential-records"
import { clientKey, connectionKey, createConnectionVault } from "../src/host/accounts/vault"
import { SecretBytes } from "../src/shared/secret-bytes"
import { memoryCredentials } from "./support/accounts"

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const textsOf = async (values: Readonly<Record<string, SecretBytes>>) => {
  const texts: Record<string, string> = {}
  for (const [key, value] of Object.entries(values)) {
    texts[key] = await value.copy().use((bytes) => decoder.decode(bytes))
  }
  return texts
}

describe("the connection vault", () => {
  it("writes, reads and removes an OAuth grant under the connector-hub scope", async () => {
    const records = memoryCredentials()
    const vault = createConnectionVault(records)
    const grant = {
      version: 1 as const,
      refreshToken: "refresh-1",
      scopes: ["openid", "mail.read"],
      subject: "u1",
      email: "ann@acme.test",
    }
    await vault.writeGrant("conn-1", grant)
    expect(connectionKey("conn-1")).toBe("connector-hub/connection-conn-1")
    expect(records.records.get("connector-hub/connection-conn-1")).toEqual({
      kind: "grant",
      payload: grant,
    })
    expect(await vault.grant("conn-1")).toEqual(grant)
    await vault.removeGrant("conn-1")
    expect(records.records.size).toBe(0)
    await expect(vault.grant("conn-1")).rejects.toThrow("stored credentials are missing")
  })

  it("refuses a grant record that it did not write", async () => {
    const records = memoryCredentials()
    records.records.set("connector-hub/connection-conn-1", {
      kind: "grant",
      payload: { version: 2 },
    })
    await expect(createConnectionVault(records).grant("conn-1")).rejects.toThrow(
      "not one connector-hub wrote",
    )
  })

  it("writes, reads and clears an OAuth client secret", async () => {
    const records = memoryCredentials()
    const vault = createConnectionVault(records)
    expect(clientKey("acme")).toBe("connector-hub/oauth-client-acme")
    expect(await vault.clientSecret("acme")).toBeUndefined()
    await vault.writeClientSecret("acme", "s3cret")
    expect(await vault.clientSecret("acme")).toBe("s3cret")
    expect(records.records.get("connector-hub/oauth-client-acme")).toEqual({
      kind: "grant",
      payload: { version: 1, clientSecret: "s3cret" },
    })
    await vault.writeClientSecret("acme", undefined)
    expect(records.records.size).toBe(0)
  })

  it("refuses a client secret record that it did not write", async () => {
    const records = memoryCredentials()
    records.records.set("connector-hub/oauth-client-acme", { kind: "api-key", key: "x" })
    await expect(createConnectionVault(records).clientSecret("acme")).rejects.toThrow(
      "not one connector-hub wrote",
    )
  })

  it("refuses a connection id that cannot name a credential key", async () => {
    await expect(
      createConnectionVault(memoryCredentials()).writeGrant("Bad", {
        version: 1,
        refreshToken: "r",
        scopes: [],
        subject: "u",
      }),
    ).rejects.toThrow("credential key")
  })
})

describe("credential and secret value records", () => {
  it("writes and reads the values of a key separately from the connection record", async () => {
    const records = memoryCredentials()
    const credentials = createCredentialRecords(records)
    await credentials.write("conn-1", { "api-key": SecretBytes.from(encoder.encode("key-ann1")) })
    expect(records.records.get("connector-hub/credential-conn-1")).toEqual({
      kind: "grant",
      payload: { version: 1, secrets: { "api-key": "key-ann1" } },
    })
    expect(await textsOf(await credentials.read("conn-1"))).toEqual({ "api-key": "key-ann1" })
    await credentials.remove("conn-1")
    expect(records.records.size).toBe(0)
    await expect(credentials.read("conn-1")).rejects.toThrow("stored key")
  })

  it("reads and writes secret values, removing an empty set", async () => {
    const records = memoryCredentials()
    const secrets = createSecretValueRecords(records)
    expect(await textsOf(await secrets.read("conn-1"))).toEqual({})
    await secrets.write("conn-1", {
      TOKEN: SecretBytes.from(encoder.encode("abc")),
      TEAM: SecretBytes.from(encoder.encode("one")),
    })
    expect(records.records.get("connector-hub/secret-conn-1")).toEqual({
      kind: "grant",
      payload: { version: 1, secrets: { TOKEN: "abc", TEAM: "one" } },
    })
    expect(await textsOf(await secrets.read("conn-1"))).toEqual({ TOKEN: "abc", TEAM: "one" })
    await secrets.remove("conn-1")
    expect(records.records.size).toBe(0)
  })

  it("wipes the secrets it is given", () => {
    const values = {
      a: SecretBytes.from(encoder.encode("one")),
      b: SecretBytes.from(encoder.encode("two")),
    }
    wipeSecrets(values)
    expect(values.a.spent).toBe(true)
    expect(values.b.spent).toBe(true)
  })
})
