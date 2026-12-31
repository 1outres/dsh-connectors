import { describe, expect, it } from "vitest"
import { accountNameMissing, accountNameRule, labelOf } from "../src/client/accounts/account-name"
import type { ConnectionProviderView } from "../src/contract"

const oauth = (identity?: "named"): ConnectionProviderView => ({
  id: "mcp-files",
  name: "Files",
  services: [],
  method: {
    kind: "oauth",
    client: { kind: "registered", secretSet: false, configured: false },
    callbackPath: "/connector-hub/oauth/callback",
  },
  development: false,
  ...(identity === undefined ? {} : { identity }),
})

const secret = (identity?: "named"): ConnectionProviderView => ({
  ...oauth(identity),
  method: { kind: "secret", fields: [] },
})

describe("the name of a new account", () => {
  it("is required when the provider does not identify its accounts", () => {
    expect(accountNameRule({ provider: oauth("named") })).toBe("required")
    expect(accountNameRule({ provider: secret("named") })).toBe("required")
  })

  it("is not asked when OAuth identifies the account", () => {
    expect(accountNameRule({ provider: oauth() })).toBe("none")
  })

  it("is optional when a key identifies the account", () => {
    expect(accountNameRule({ provider: secret() })).toBe("optional")
  })

  it("is not asked when an account signs in again", () => {
    expect(accountNameRule({ provider: oauth("named"), connectionId: "c1" })).toBe("none")
    expect(accountNameRule({ provider: secret("named"), connectionId: "c1" })).toBe("none")
  })

  it("is missing only when it is required and blank", () => {
    expect(accountNameMissing("required", "  ")).toBe(true)
    expect(accountNameMissing("required", "Work")).toBe(false)
    expect(accountNameMissing("optional", "")).toBe(false)
    expect(accountNameMissing("none", "")).toBe(false)
  })

  it("is sent without the spaces around it, and left out when it is blank", () => {
    expect(labelOf(" Work ")).toEqual({ label: "Work" })
    expect(labelOf("  ")).toEqual({})
  })
})
