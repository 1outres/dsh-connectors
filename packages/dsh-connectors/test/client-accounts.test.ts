import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { AccountsPage } from "../src/client/accounts/AccountsPage"
import { SignInPanel } from "../src/client/accounts/SignInPanel"
import { FaceContext } from "../src/client/face"
import { en, ja } from "../src/client/i18n"
import {
  CONNECTION_PROVIDER_FAILURE_CODES,
  type ConnectionProviderReadiness,
  type ConnectionProviderView,
  type CredentialServerRule,
} from "../src/contract"
import { fakeFace, t, translateWith } from "./support/client"

const managed = (readiness: ConnectionProviderReadiness): ConnectionProviderView => ({
  id: "proton",
  name: "Proton Mail",
  services: [],
  method: { kind: "managed", readiness },
  development: false,
})

const registered = (configured: boolean): ConnectionProviderView => ({
  id: "mcp-files",
  name: "Files",
  services: [{ connectorId: "files", name: "Files", scopes: ["files.read"] }],
  method: {
    kind: "oauth",
    client: {
      kind: "registered",
      ...(configured ? { clientId: "id" } : {}),
      secretSet: configured,
      configured,
    },
    callbackPath: "/connector-hub/oauth/callback",
  },
  development: false,
})

const credential = (server: CredentialServerRule): ConnectionProviderView => ({
  id: "notes",
  name: "Notes",
  services: [],
  method: {
    kind: "credential",
    server,
    fields: [{ key: "api-key", kind: "secret", label: { en: "API key" }, maxLength: 40 }],
  },
  development: false,
})

const render = (provider: ConnectionProviderView, translate = t) => {
  const face = { ...fakeFace().face, t: translate }
  return renderToStaticMarkup(
    createElement(
      FaceContext.Provider,
      { value: face },
      createElement(SignInPanel, {
        provider,
        services: ["mail"],
        onDone: () => {},
        onCancel: () => {},
      }),
    ),
  )
}

describe("managed provider failures in the accounts panel", () => {
  it("has a text in English and Japanese for every failure code", () => {
    for (const code of CONNECTION_PROVIDER_FAILURE_CODES) {
      expect(() => translateWith(en)(`readiness.failure.${code}`)).not.toThrow()
      expect(() => translateWith(ja)(`readiness.failure.${code}`)).not.toThrow()
    }
  })

  it("shows a failure from its code in the language of the screen", () => {
    const provider = managed({
      state: "failed",
      code: "missing-pass",
      reason: "pass is not installed on the Host (install pass)",
    })
    const english = render(provider)
    expect(english).toContain(en["readiness.failure.missing-pass"])
    expect(english).not.toContain("pass is not installed on the Host")
    const japanese = render(provider, translateWith(ja))
    expect(japanese).toContain(ja["readiness.failure.missing-pass"])
    expect(japanese).not.toContain("pass is not installed on the Host")
  })
})

describe("a client that the provider registers itself", () => {
  it("signs in and registers the client again instead of asking for a client by hand", () => {
    const html = render(registered(false))
    expect(html).toContain('data-dshc-oauth="mcp-files"')
    expect(html).not.toContain('data-dshc-oauth-client=""')
  })

  it("offers to forget the registered client on the accounts page", () => {
    const { face } = fakeFace({
      accounts: {
        providers: [registered(true)],
        connections: [],
        attempts: [],
        removals: [],
      },
    })
    const html = renderToStaticMarkup(
      createElement(FaceContext.Provider, { value: face }, createElement(AccountsPage)),
    )
    expect(html).toContain("Forget the registered client")
    expect(html).toContain('data-dshc-account-forget-client=""')
  })
})

describe("the name input of a sign-in", () => {
  const signInButton = /<button[^>]*data-variant="primary"[^>]*>/

  it("asks for a name before OAuth when the provider does not identify its accounts", () => {
    const html = render({ ...registered(true), identity: "named" })
    expect(html).toContain('aria-label="Name"')
    expect(html).toContain("Required. A name that tells this account apart from others.")
    expect(html.match(signInButton)?.[0]).toContain("disabled")
  })

  it("does not ask for a name when OAuth identifies the account", () => {
    const html = render(registered(true))
    expect(html).not.toContain('aria-label="Name"')
    expect(html.match(signInButton)?.[0]).not.toContain("disabled")
  })

  it("says that the name of a key account is required when the provider does not identify it", () => {
    const server = { kind: "fixed", url: "https://notes.example.com" } as const
    expect(render({ ...credential(server), identity: "named" })).toContain("Required. A name")
    expect(render(credential(server))).toContain("Optional. A name")
  })
})

describe("the server input of a credential provider", () => {
  it("starts with the default server when the provider gives one", () => {
    const html = render(
      credential({
        kind: "asked",
        label: { en: "Notes URL" },
        help: { en: "Enter the address of your notes." },
        example: "https://notes.example.com",
        default: "https://notes.example.com",
      }),
    )
    expect(html).toContain('value="https://notes.example.com"')
    expect(html).toContain('placeholder="https://notes.example.com"')
    expect(html).toContain("Enter the address of your notes.")
  })

  it("starts empty when the provider gives no default", () => {
    const html = render(
      credential({
        kind: "asked",
        label: { en: "Notes URL" },
        example: "https://notes.example.com",
      }),
    )
    expect(html).toContain('value=""')
    expect(html).toContain('placeholder="https://notes.example.com"')
  })
})
