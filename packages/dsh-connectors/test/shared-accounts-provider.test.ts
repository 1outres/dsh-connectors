import { describe, expect, it } from "vitest"
import type {
  ConnectionProvider,
  CredentialConnectionProvider,
  ManagedConnectionProvider,
  OAuthConnectionProvider,
  SecretConnectionProvider,
} from "../src/contract"
import { connectionStatusOf } from "../src/shared/accounts-managed"
import { providerProblem } from "../src/shared/accounts-provider"

const oauthProvider = (): OAuthConnectionProvider => ({
  kind: "oauth",
  id: "acme",
  name: "Acme",
  oauth: {
    authorizationEndpoint: "https://as.test/authorize",
    tokenEndpoint: "https://as.test/token",
    identityScopes: ["openid"],
  },
  async identify() {
    return { subject: "u1" }
  },
})

const managedProvider = (): ManagedConnectionProvider<unknown> => ({
  kind: "managed",
  id: "proton",
  name: "Proton Mail",
  readiness: { read: () => ({ state: "ready" }), subscribe: () => () => {} },
  signIn: {
    begin: async () => ({
      first: { kind: "open-url", id: "go", url: "https://go.test" },
      submit: async () => ({ kind: "failed", reason: { en: "no" } }),
      end: async () => {},
    }),
  },
  accounts: { read: () => ({ kind: "active" }), subscribe: () => () => {} },
  open: async () => ({ ok: true, access: {}, release: async () => {} }),
  remove: async () => ({ removed: true }),
})

const credentialProvider = (): CredentialConnectionProvider<unknown> => ({
  kind: "credential",
  id: "notes",
  name: "Notes",
  server: {
    kind: "asked",
    label: { en: "Notes URL" },
    example: "https://notes.example.com",
  },
  fields: [
    {
      key: "api-key",
      kind: "secret",
      label: { en: "API key" },
      maxLength: 40,
    },
  ],
  http: { secret: "api-key", authorization: { kind: "bearer" }, rejected: [401] },
  async verify() {
    return { ok: true, account: { subject: "u1" } }
  },
  open: () => ({}),
})

const secretProvider = (): SecretConnectionProvider<unknown> => ({
  kind: "secret",
  id: "mcp-demo",
  name: "Demo",
  identity: "named",
  fields: [{ key: "TOKEN", kind: "secret", label: { en: "Token" }, maxLength: 8192 }],
  open: () => ({}),
})

const withChange = (provider: ConnectionProvider, change: Record<string, unknown>) =>
  ({ ...provider, ...change }) as unknown as ConnectionProvider

describe("connection providers at registration", () => {
  it("accept well formed providers of each kind", () => {
    expect(providerProblem(oauthProvider())).toBeUndefined()
    expect(providerProblem(managedProvider())).toBeUndefined()
    expect(providerProblem(credentialProvider())).toBeUndefined()
    expect(providerProblem(secretProvider())).toBeUndefined()
  })

  it("refuses a bad id, name, services list and guide", () => {
    const base: ConnectionProvider = oauthProvider()
    expect(providerProblem(withChange(base, { id: "Bad-Id" }))).toContain("provider id")
    expect(providerProblem(withChange(base, { name: " " }))).toContain("no name")
    expect(providerProblem(withChange(base, { services: "later" }))).toContain(
      "services must be a list",
    )
    expect(providerProblem(withChange(base, { services: ["Later"] }))).toContain(
      "not a connector id",
    )
    expect(providerProblem(withChange(base, { services: ["a", "a"] }))).toContain("twice")
    expect(providerProblem(withChange(base, { services: ["later"] }))).toBeUndefined()
    expect(providerProblem(withChange(base, { guide: "http://notes.example" }))).toContain(
      "https URL",
    )
  })

  it("checks OAuth declarations", () => {
    const base = oauthProvider()
    expect(providerProblem(withChange({ ...base, identity: "named" }, {}))).toBe(
      'provider "acme": a named oauth provider does not identify its accounts',
    )
    expect(
      providerProblem({
        ...base,
        identity: "named",
        identify: undefined,
        client: { kind: "registered" },
      } as unknown as ConnectionProvider),
    ).toBe('provider "acme": a registered client is a register function and nothing else')
    expect(
      providerProblem(withChange(base, { oauth: { ...base.oauth, tokenEndpoint: "not a url" } })),
    ).toContain("oauth.tokenEndpoint")
    expect(
      providerProblem(withChange(base, { oauth: { ...base.oauth, identityScopes: [" "] } })),
    ).toContain("identityScopes")
    expect(
      providerProblem(withChange(base, { oauth: { ...base.oauth, tokenParameters: { a: 1 } } })),
    ).toContain("tokenParameters")
    expect(
      providerProblem({
        ...base,
        identity: "named",
        identify: undefined,
      } as unknown as ConnectionProvider),
    ).toBeUndefined()
  })

  it("checks managed declarations", () => {
    const base = managedProvider()
    expect(providerProblem(withChange(base, { identity: "named" }))).toContain("identity")
    expect(providerProblem(withChange(base, { open: undefined }))).toBe(
      'provider "proton" has no open',
    )
    expect(providerProblem(withChange(base, { remove: undefined }))).toBe(
      'provider "proton" has no remove',
    )
    expect(providerProblem(withChange(base, { signIn: {} }))).toContain("signIn.begin")
    expect(providerProblem(withChange(base, { accounts: {} }))).toContain(
      "accounts with read and subscribe",
    )
  })

  it("checks credential declarations and field rules", () => {
    const base = credentialProvider()
    const [secret] = base.fields
    const text = {
      key: "workspace",
      kind: "text" as const,
      label: { en: "Workspace" },
      required: false,
      maxLength: 20,
    }
    const cases: [Record<string, unknown>, string][] = [
      [{ verify: undefined }, 'provider "notes" has no verify'],
      [{ open: undefined }, 'provider "notes" has no open'],
      [{ server: { example: "https://x.example" } }, "server is neither asked nor fixed"],
      [{ server: { kind: "asked", label: { en: "URL" } } }, "has no server example"],
      [
        {
          server: {
            kind: "asked",
            label: { en: "URL" },
            example: "https://x.example",
            default: "x.example",
          },
        },
        "server.default is not an http or https URL",
      ],
      [
        {
          server: {
            kind: "asked",
            label: { en: "URL" },
            example: "https://x.example",
            default: "ftp://x.example",
          },
        },
        "server.default is not an http or https URL",
      ],
      [{ fields: [] }, "1 to 8 fields"],
      [{ fields: [{ ...secret, key: "Api" }] }, "a field key that is not"],
      [{ fields: [secret, secret] }, 'has the field "api-key" twice'],
      [{ fields: [{ ...secret, label: {} }] }, 'the field "api-key" has no English label'],
      [{ fields: [{ ...secret, maxLength: 0 }] }, "not 1 to 4096"],
      [{ fields: [{ ...secret, pattern: "(" }] }, "pattern that is not a regular expression"],
      [{ fields: [secret, { ...text, required: "yes" }] }, "does not say if it is required"],
      [{ fields: [text] }, "has no secret field"],
      [
        { http: { secret: "workspace", authorization: { kind: "bearer" }, rejected: [401] } },
        "http.secret is not one of its secret fields",
      ],
      [
        { http: { secret: "api-key", authorization: { kind: "basic" }, rejected: [401] } },
        "not bearer or a header",
      ],
      [
        {
          http: {
            secret: "api-key",
            authorization: { kind: "header", name: "x key" },
            rejected: [401],
          },
        },
        "cannot carry the key",
      ],
      [
        {
          http: {
            secret: "api-key",
            authorization: { kind: "header", name: "Cookie" },
            rejected: [401],
          },
        },
        "cannot carry the key",
      ],
      [
        { http: { secret: "api-key", authorization: { kind: "bearer" }, rejected: [302] } },
        "statuses from 400 to 599",
      ],
    ]
    for (const [change, problem] of cases) {
      expect(providerProblem(withChange(base, change))).toContain(problem)
    }
    expect(
      providerProblem(
        withChange(base, {
          server: { kind: "fixed", url: "https://notes.example.com" },
          fields: [secret, text],
        }),
      ),
    ).toBeUndefined()
    expect(
      providerProblem(
        withChange(base, {
          server: {
            kind: "asked",
            label: { en: "URL" },
            example: "https://x.example",
            default: "https://notes.example.com",
          },
        }),
      ),
    ).toBeUndefined()
  })

  it("checks secret declarations", () => {
    const base = secretProvider()
    const field = { key: "TOKEN", kind: "secret" as const, label: { en: "Token" }, maxLength: 8192 }
    const cases: [Record<string, unknown>, string][] = [
      [{ identity: undefined }, "secret providers name their accounts"],
      [{ identity: "other" }, 'identity is not "named"'],
      [{ open: undefined }, 'provider "mcp-demo" has no open'],
      [{ fields: [] }, "1 to 32 fields"],
      [{ fields: [{ ...field, kind: "text", required: false }] }, "all secrets"],
      [{ fields: [{ ...field, maxLength: 8193 }] }, "not 1 to 8192"],
      [{ fields: [{ ...field, key: "1token" }] }, "a field key that is not"],
      [{ server: { kind: "fixed", url: "https://x.test" } }, "no server, http or verify"],
    ]
    for (const [change, problem] of cases) {
      expect(providerProblem(withChange(base, change))).toContain(problem)
    }
  })

  it("refuses an unknown kind", () => {
    expect(providerProblem(withChange(oauthProvider(), { kind: "other" }))).toContain(
      "kind that is not oauth, managed, credential or secret",
    )
  })
})

describe("managed account states", () => {
  it("maps each state to a connection status", () => {
    expect(connectionStatusOf({ kind: "active" }, "Proton")).toEqual({ status: "active" })
    expect(connectionStatusOf({ kind: "signed-out", reason: "logged out" }, "Proton")).toEqual({
      status: "needs-reauth",
      reason: { en: "logged out" },
    })
    expect(connectionStatusOf({ kind: "missing" }, "Proton")).toEqual({
      status: "revoked",
      reason: { en: "Proton no longer has this account" },
    })
    expect(connectionStatusOf({ kind: "failing", reason: "down" }, "Proton")).toEqual({
      status: "error",
      reason: { en: "down" },
    })
  })
})
