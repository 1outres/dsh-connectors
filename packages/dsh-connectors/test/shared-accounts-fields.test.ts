import { describe, expect, it } from "vitest"
import {
  checkServer,
  consentProblem,
  credentialFieldRequired,
  credentialPatternMatches,
  credentialServerHost,
  credentialServerPlain,
  isNormalServer,
  normalizeServer,
} from "../src/shared/accounts-fields"

describe("credential fields", () => {
  const secret = {
    key: "api-key",
    kind: "secret" as const,
    label: { en: "API key" },
    maxLength: 40,
  }
  const text = {
    key: "workspace",
    kind: "text" as const,
    label: { en: "Workspace" },
    required: false,
    pattern: "^[a-z]+$",
    maxLength: 20,
  }

  it("says when a field is required", () => {
    expect(credentialFieldRequired(secret)).toBe(true)
    expect(credentialFieldRequired(text)).toBe(false)
    expect(credentialFieldRequired({ ...text, required: true })).toBe(true)
  })

  it("checks a field pattern", () => {
    expect(credentialPatternMatches(secret, "anything")).toBe(true)
    expect(credentialPatternMatches(text, "docs")).toBe(true)
    expect(credentialPatternMatches(text, "Docs")).toBe(false)
  })
})

describe("credential servers", () => {
  it("makes a server URL into its one normal form", () => {
    expect(normalizeServer("https://Wiki.Example.com/")).toBe("https://wiki.example.com")
    expect(normalizeServer(" https://wiki.example.com/outline/ ")).toBe(
      "https://wiki.example.com/outline",
    )
    expect(normalizeServer("https://bücher.example")).toBe("https://xn--bcher-kva.example")
    expect(normalizeServer("http://10.0.0.5:3000")).toBe("http://10.0.0.5:3000")
    expect(isNormalServer("https://wiki.example.com/outline")).toBe(true)
    expect(isNormalServer("https://wiki.example.com/outline/")).toBe(false)
  })

  it("refuses what is not a plain http(s) server", () => {
    const cases: [unknown, string][] = [
      [1, "the server URL must be text"],
      ["wiki.example.com", "the server URL is not a URL"],
      ["ftp://wiki.example.com", "the server URL must be an https or http URL"],
      ["https://ann:pw@wiki.example.com", "the server URL must not hold a user name or a password"],
      ["https://wiki.example.com/?team=1", "the server URL must not hold a query or a fragment"],
      ["https://wiki.example.com/#top", "the server URL must not hold a query or a fragment"],
      [
        `https://wiki.example.com/${"a".repeat(2048)}`,
        "the server URL is longer than 2048 characters",
      ],
    ]
    for (const [input, problem] of cases) expect(() => normalizeServer(input)).toThrow(problem)
    expect(checkServer(1)).toEqual({ ok: false, problem: "the server URL must be text" })
  })

  it("asks for consent before a key goes over http", () => {
    expect(consentProblem("http://wiki.lan", undefined)).toBe(
      "an http URL sends the key without encryption; agree to it before you connect",
    )
    expect(consentProblem("http://wiki.lan", true)).toBeUndefined()
    expect(consentProblem("http://wiki.lan", "yes")).toBe("plainHttp must be true")
    expect(consentProblem("https://wiki.example.com", undefined)).toBeUndefined()
    expect(consentProblem("https://wiki.example.com", true)).toBe(
      "plainHttp is only for an http URL",
    )
  })

  it("reads the host and whether the server is plain http", () => {
    expect(credentialServerHost("https://wiki.example.com/api")).toBe("wiki.example.com")
    expect(credentialServerPlain("http://wiki.example.com")).toBe(true)
    expect(credentialServerPlain("https://wiki.example.com")).toBe(false)
  })
})
