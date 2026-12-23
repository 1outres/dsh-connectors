import { describe, expect, it } from "vitest"
import {
  CONNECTION_CALLBACK_PATH,
  CONNECTION_METHODS,
  CONNECTION_PROVIDER_FAILURE_CODES,
  CONNECTION_STATUSES,
  MAX_CONNECTION_LABEL,
  MAX_CREDENTIAL_FIELD_LENGTH,
  MAX_CREDENTIAL_FIELDS,
  MAX_CREDENTIAL_RESPONSE_BYTES,
  MAX_CREDENTIAL_SERVER_LENGTH,
  MAX_CREDENTIAL_TIMEOUT_MS,
  MAX_SECRET_FIELD_LENGTH,
  MAX_SECRET_FIELDS,
  MAX_SIGN_IN_FIELD_LENGTH,
  OAUTH_CLIENT_AUTH_METHODS,
} from "../src/contract"

describe("the account contract", () => {
  it("has the four connection methods and four statuses", () => {
    expect(CONNECTION_METHODS).toEqual(["oauth", "managed", "credential", "secret"])
    expect(CONNECTION_STATUSES).toEqual(["active", "needs-reauth", "revoked", "error"])
  })

  it("has one callback path of its own", () => {
    expect(CONNECTION_CALLBACK_PATH).toBe("/connector-hub/oauth/callback")
  })

  it("knows the three OAuth client authentication methods", () => {
    expect(OAUTH_CLIENT_AUTH_METHODS).toEqual(["none", "client_secret_post", "client_secret_basic"])
  })

  it("knows the provider failure codes", () => {
    expect(CONNECTION_PROVIDER_FAILURE_CODES).toEqual([
      "unsupported-host",
      "missing-loader",
      "missing-pass",
      "missing-gpg",
      "missing-gpgconf",
      "bridge-start",
      "bridge-version",
      "bridge-install",
      "bridge-setup",
      "bridge-busy",
      "bridge-ports",
      "bridge-keychain",
      "bridge-update",
      "bridge-stopped",
      "bridge-missing",
      "bridge-prepare",
    ])
  })

  it("keeps the limits of the account inputs", () => {
    expect(MAX_CONNECTION_LABEL).toBe(60)
    expect(MAX_CREDENTIAL_FIELDS).toBe(8)
    expect(MAX_SECRET_FIELDS).toBe(32)
    expect(MAX_CREDENTIAL_FIELD_LENGTH).toBe(4096)
    expect(MAX_SECRET_FIELD_LENGTH).toBe(8192)
    expect(MAX_CREDENTIAL_SERVER_LENGTH).toBe(2048)
    expect(MAX_SIGN_IN_FIELD_LENGTH).toBe(1024)
    expect(MAX_CREDENTIAL_RESPONSE_BYTES).toBe(32 * 1024 * 1024)
    expect(MAX_CREDENTIAL_TIMEOUT_MS).toBe(120_000)
  })
})
