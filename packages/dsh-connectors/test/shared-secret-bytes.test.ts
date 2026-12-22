import { describe, expect, it } from "vitest"
import { SecretBytes } from "../src/shared/secret-bytes"

const encoder = new TextEncoder()
const decoder = new TextDecoder()

describe("a secret value", () => {
  it("copies the bytes it is given and wipes the input", async () => {
    const bytes = encoder.encode("abc")
    const secret = SecretBytes.from(bytes)
    expect(secret.length).toBe(3)
    expect(secret.spent).toBe(false)
    expect([...bytes]).toEqual([0, 0, 0])
    expect(await secret.copy().use((own) => decoder.decode(own))).toBe("abc")
  })

  it("uses the bytes once and wipes them", async () => {
    const secret = SecretBytes.from(encoder.encode("hunter2"))
    expect(await secret.use((bytes) => decoder.decode(bytes))).toBe("hunter2")
    expect(secret.spent).toBe(true)
    await expect(secret.use(() => "x")).rejects.toThrow("already used")
    expect(() => secret.copy()).toThrow("already used")
  })

  it("wipes a secret explicitly", () => {
    const secret = SecretBytes.from(encoder.encode("hunter2"))
    secret.wipe()
    expect(secret.spent).toBe(true)
  })

  it("gives base64 bytes that still hide the value", async () => {
    const secret = SecretBytes.from(encoder.encode("hello"))
    const encoded = secret.base64()
    expect(await encoded.use((bytes) => decoder.decode(bytes))).toBe("aGVsbG8=")
    expect(secret.spent).toBe(false)
  })

  it("shows no value in text or JSON", () => {
    const secret = SecretBytes.from(encoder.encode("hunter2"))
    expect(String(secret)).toBe("[secret]")
    expect(JSON.stringify(secret)).toBe('"[secret]"')
  })

  it("refuses something that is not bytes", () => {
    expect(() => SecretBytes.from("hunter2" as never)).toThrow("Uint8Array")
  })
})
