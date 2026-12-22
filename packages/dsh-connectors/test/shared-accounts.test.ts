import { describe, expect, it } from "vitest"
import {
  connectionLabelProblem,
  connectionName,
  isOAuthClientAuthMethod,
  oauthClientRegistrationOf,
  parseOAuthClientChange,
  signInOriginOf,
} from "../src/shared/accounts"

describe("connection labels and names", () => {
  it("names a connection by its label, adding the email when it differs", () => {
    expect(connectionName({ label: "Work", account: { subject: "u1" } })).toBe("Work")
    expect(
      connectionName({ label: "Work", account: { subject: "u1", email: "ann@test.example" } }),
    ).toBe("Work <ann@test.example>")
    expect(
      connectionName({
        label: "ann@test.example",
        account: { subject: "u1", email: "ANN@test.example" },
      }),
    ).toBe("ann@test.example")
  })

  it("refuses empty, long and control-character labels", () => {
    expect(connectionLabelProblem("Work")).toBeUndefined()
    expect(connectionLabelProblem("  ")).toContain("empty")
    expect(connectionLabelProblem("a".repeat(61))).toContain("60")
    expect(connectionLabelProblem("a\u0007b")).toContain("control")
  })
})

describe("the sign-in origin", () => {
  it("takes an http or https origin without a path", () => {
    expect(signInOriginOf("https://dsh.example")).toBe("https://dsh.example")
    expect(signInOriginOf("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000")
  })

  it("refuses what is not an origin", () => {
    for (const input of [
      7,
      "dsh.example",
      "https://dsh.example/path",
      "https://dsh.example/",
      "ftp://dsh.example",
    ]) {
      expect(() => signInOriginOf(input)).toThrow()
    }
  })
})

describe("OAuth client registrations", () => {
  it("accepts the three authentication methods and checks the secret", () => {
    expect(
      oauthClientRegistrationOf(
        { clientId: "id", clientSecret: "s", tokenEndpointAuthMethod: "client_secret_post" },
        "Acme",
      ),
    ).toEqual({ clientId: "id", clientSecret: "s", tokenEndpointAuthMethod: "client_secret_post" })
    expect(
      oauthClientRegistrationOf({ clientId: "id", tokenEndpointAuthMethod: "none" }, "Acme"),
    ).toEqual({ clientId: "id", tokenEndpointAuthMethod: "none" })
    expect(() =>
      oauthClientRegistrationOf({ clientId: "id", tokenEndpointAuthMethod: "none" }, "Acme"),
    ).not.toThrow()
  })

  it("refuses an empty registration and a secret that is missing or unusable", () => {
    expect(() => oauthClientRegistrationOf(undefined, "Acme")).toThrow("registered no OAuth client")
    expect(() =>
      oauthClientRegistrationOf({ clientId: "bad id", tokenEndpointAuthMethod: "none" }, "Acme"),
    ).toThrow("printable")
    expect(() =>
      oauthClientRegistrationOf({ clientId: "id", tokenEndpointAuthMethod: "other" }, "Acme"),
    ).toThrow("does not know")
    expect(() =>
      oauthClientRegistrationOf(
        { clientId: "id", tokenEndpointAuthMethod: "client_secret_post" },
        "Acme",
      ),
    ).toThrow("usable secret")
    expect(() =>
      oauthClientRegistrationOf(
        {
          clientId: "id",
          clientSecret: "s".repeat(513),
          tokenEndpointAuthMethod: "client_secret_basic",
        },
        "Acme",
      ),
    ).toThrow("usable secret")
  })

  it("tells the three auth methods apart", () => {
    expect(isOAuthClientAuthMethod("none")).toBe(true)
    expect(isOAuthClientAuthMethod("client_secret_basic")).toBe(true)
    expect(isOAuthClientAuthMethod("implicit")).toBe(false)
  })
})

describe("OAuth client changes", () => {
  it("accepts keep, set and clear", () => {
    expect(parseOAuthClientChange({ clientId: "id", clientSecret: { op: "keep" } })).toEqual({
      clientId: "id",
      clientSecret: { op: "keep" },
    })
    expect(
      parseOAuthClientChange({ clientId: " id ", clientSecret: { op: "set", value: " s3cret " } }),
    ).toEqual({ clientId: "id", clientSecret: { op: "set", value: "s3cret" } })
    expect(parseOAuthClientChange({ clientId: "", clientSecret: { op: "clear" } })).toEqual({
      clientId: "",
      clientSecret: { op: "clear" },
    })
  })

  it("refuses an unknown key, a bad client id and a bad secret", () => {
    expect(() =>
      parseOAuthClientChange({ clientId: "id", clientSecret: { op: "keep" }, extra: 1 }),
    ).toThrow('"extra"')
    expect(() => parseOAuthClientChange({ clientId: 7, clientSecret: { op: "keep" } })).toThrow(
      "clientId",
    )
    expect(() =>
      parseOAuthClientChange({ clientId: "bad id", clientSecret: { op: "keep" } }),
    ).toThrow("printable")
    expect(() =>
      parseOAuthClientChange({ clientId: "id", clientSecret: { op: "set", value: "a b" } }),
    ).toThrow("without spaces")
    expect(() =>
      parseOAuthClientChange({ clientId: "id", clientSecret: { op: "remove" } }),
    ).toThrow("keep, set or clear")
  })
})
