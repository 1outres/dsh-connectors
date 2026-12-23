import { describe, expect, it } from "vitest"
import {
  type CredentialHttp,
  type CredentialOpened,
  type CredentialRequest,
  SecretBytes,
} from "../src/contract"
import { createMcpProvider } from "../src/host/mcp/provider"
import type { McpFetch, McpFetchResponse } from "../src/mcp/fetch"
import type { McpOAuthDiscovery } from "../src/shared/mcp-oauth"
import type { McpServerInput } from "../src/shared/mcp-server"
import { deadline } from "./support/mcp"

const encoder = new TextEncoder()

function respond(status: number, headers: Record<string, string>, text?: string): McpFetchResponse {
  const bytes = text === undefined ? new Uint8Array(0) : encoder.encode(text)
  const lower = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  )
  return {
    status,
    headers: {
      forEach(callback) {
        for (const [name, value] of Object.entries(lower)) callback(value, name)
      },
    },
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        if (bytes.byteLength > 0) controller.enqueue(bytes)
        controller.close()
      },
    }),
  }
}

const headerServer: McpServerInput = {
  id: "notes",
  name: "Notes",
  transport: { kind: "http", url: "https://notes.example/mcp" },
  auth: { kind: "header", header: { kind: "header", name: "X-Api-Key" } },
}

const discovery: McpOAuthDiscovery = {
  resource: "https://notes.example/mcp",
  resourceMetadataUrl: "https://notes.example/.well-known/oauth-protected-resource/mcp",
  authorizationServer: "https://auth.example",
  authorizationEndpoint: "https://auth.example/authorize",
  tokenEndpoint: "https://auth.example/token",
  registrationEndpoint: "https://auth.example/register",
  scopes: ["notes.read"],
  scopesSupported: ["notes.read"],
  tokenEndpointAuthMethods: ["client_secret_post"],
  discoveredAt: 1,
}

const oauthServer: McpServerInput = {
  id: "notes",
  name: "Notes",
  transport: { kind: "http", url: "https://notes.example/mcp" },
  auth: { kind: "oauth", scopes: [] },
}

const secretServer: McpServerInput = {
  id: "files",
  name: "Files",
  transport: {
    kind: "stdio",
    command: "node",
    args: ["server.js"],
    env: {},
    accountEnv: ["API_TOKEN", "TEAM"],
  },
  auth: { kind: "none" },
}

const credentialHttp = (answer: (request: CredentialRequest) => number): CredentialHttp => ({
  async request(request) {
    const status = answer(request)
    if (status === 401) return { status, headers: {}, body: new Uint8Array(0), truncated: false }
    const text =
      status === 202
        ? ""
        : JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              protocolVersion: "2025-06-18",
              capabilities: {},
              serverInfo: { name: "fake", version: "1" },
            },
          })
    const headers: Record<string, string> =
      status === 202 ? {} : { "content-type": "application/json" }
    return {
      status,
      headers,
      body: encoder.encode(text),
      truncated: false,
    }
  },
})

const opened = (http: CredentialHttp, server: string): CredentialOpened => ({
  info: {
    id: "conn-1",
    provider: "mcp-notes",
    method: "credential",
    services: ["notes"],
    label: "work",
    account: { subject: "conn-1" },
    status: "active",
    createdAt: 1,
    authorizedAt: 1,
  },
  server,
  parameters: {},
  http,
})

describe("an MCP provider", () => {
  it("keeps the account variables of a stdio server in a secret provider", () => {
    const provider = createMcpProvider(secretServer, undefined, {
      fetch: async () => {
        throw new Error("unused")
      },
      deadline,
    })
    if (provider === undefined || provider.kind !== "secret") {
      throw new Error("there is no secret provider")
    }
    expect(provider).toMatchObject({
      kind: "secret",
      id: "mcp-files",
      name: "Files",
      identity: "named",
      services: ["files"],
      fields: [
        { key: "API_TOKEN", kind: "secret", label: { en: "API_TOKEN" }, maxLength: 8192 },
        { key: "TEAM", kind: "secret", label: { en: "TEAM" }, maxLength: 8192 },
      ],
    })
    const token = SecretBytes.from(encoder.encode("s3cret"))
    const access = provider.open({
      info: {
        id: "conn-1",
        provider: "mcp-files",
        method: "secret",
        services: ["files"],
        label: "work",
        account: { subject: "conn-1" },
        status: "active",
        createdAt: 1,
        authorizedAt: 1,
      },
      values: { API_TOKEN: token },
    })
    expect(access).toMatchObject({ kind: "secret", values: { API_TOKEN: token } })
  })

  it("makes no provider for a stdio server with no account variables", () => {
    expect(
      createMcpProvider(
        {
          id: "files",
          name: "Files",
          transport: {
            kind: "stdio",
            command: "node",
            args: ["server.js"],
            env: {},
            accountEnv: [],
          },
          auth: { kind: "none" },
        },
        undefined,
        {
          fetch: async () => {
            throw new Error("unused")
          },
          deadline,
        },
      ),
    ).toBeUndefined()
  })

  it("checks and opens a header token as a fixed-server credential", async () => {
    let seen: CredentialRequest | undefined
    const http = credentialHttp((request) => {
      seen = request
      if (request.method === "POST" && request.body?.kind === "bytes") {
        const body = JSON.parse(new TextDecoder().decode(request.body.data)) as {
          readonly method?: string
        }
        return body.method === "notifications/initialized" ? 202 : 200
      }
      return 202
    })
    const provider = createMcpProvider(headerServer, undefined, {
      fetch: async () => {
        throw new Error("unused")
      },
      deadline,
    })
    if (provider === undefined || provider.kind !== "credential") {
      throw new Error("there is no credential provider")
    }
    expect(provider).toMatchObject({
      kind: "credential",
      id: "mcp-notes",
      name: "Notes",
      identity: "named",
      services: ["notes"],
      server: { kind: "fixed", url: "https://notes.example/mcp" },
      fields: [{ key: "token", kind: "secret", maxLength: 4096 }],
      http: {
        secret: "token",
        authorization: { kind: "header", name: "X-Api-Key" },
        rejected: [401],
      },
    })
    await expect(
      provider.verify(
        { server: "https://notes.example/mcp", parameters: {}, http },
        new AbortController().signal,
      ),
    ).resolves.toEqual({ ok: true })
    expect(seen?.path).toBe("")
    const access = provider.open(opened(http, "https://notes.example/mcp"))
    expect(access).toMatchObject({ kind: "http", sender: { send: expect.any(Function) } })
    const refused = credentialHttp(() => 401)
    const wrong = await provider.verify(
      { server: "https://notes.example/mcp", parameters: {}, http: refused },
      new AbortController().signal,
    )
    expect(wrong).toMatchObject({
      ok: false,
      reason: {
        en: "The MCP server did not accept the token. Check it with the owner of the server.",
      },
    })
  })

  it("registers the OAuth endpoints and the dynamic client rule", async () => {
    const requests: { readonly url: string; readonly body: unknown }[] = []
    const fetch: McpFetch = async (url, init) => {
      const body =
        init.body === undefined
          ? undefined
          : (JSON.parse(new TextDecoder().decode(init.body)) as unknown)
      requests.push({ url, body })
      if (url === "https://auth.example/register") {
        return respond(
          201,
          {},
          JSON.stringify({
            client_id: "client-1",
            client_secret: "secret",
            token_endpoint_auth_method: "client_secret_post",
          }),
        )
      }
      return respond(404, {})
    }
    const provider = createMcpProvider(oauthServer, discovery, { fetch, deadline })
    if (provider === undefined || provider.kind !== "oauth") {
      throw new Error("there is no OAuth provider")
    }
    expect(provider).toMatchObject({
      kind: "oauth",
      id: "mcp-notes",
      name: "Notes",
      identity: "named",
      services: ["notes"],
      oauth: {
        authorizationEndpoint: "https://auth.example/authorize",
        tokenEndpoint: "https://auth.example/token",
        identityScopes: ["notes.read"],
        authorizationParameters: { resource: "https://notes.example/mcp" },
        tokenParameters: { resource: "https://notes.example/mcp" },
      },
    })
    if (provider.client?.kind !== "registered") throw new Error("the client is not registered")
    const registration = await provider.client.register(
      { redirectUri: "https://dsh.example/connector-hub/oauth/callback" },
      new AbortController().signal,
    )
    expect(registration).toEqual({
      clientId: "client-1",
      clientSecret: "secret",
      tokenEndpointAuthMethod: "client_secret_post",
    })
    expect(requests[0]?.url).toBe("https://auth.example/register")
    expect(requests[0]?.body).toMatchObject({
      redirect_uris: ["https://dsh.example/connector-hub/oauth/callback"],
    })
    const configured = createMcpProvider(
      oauthServer,
      { ...discovery, registrationEndpoint: undefined },
      { fetch, deadline },
    )
    if (configured === undefined || configured.kind !== "oauth") {
      throw new Error("there is no OAuth provider")
    }
    expect(configured.client).toEqual({ kind: "configured" })
  })
})
