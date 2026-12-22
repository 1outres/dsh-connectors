import { describe, expect, it } from "vitest"
import {
  authorizationMetadataUrls,
  DiscoveryError,
  discoverMcpOAuth,
  preferredAuthMethod,
  registerMcpOAuthClient,
  resourceMetadataUrls,
} from "../src/mcp/discovery"
import type { McpFetch, McpFetchResponse } from "../src/mcp/fetch"
import { deadline } from "./support/mcp"

function respond(
  status: number,
  headers: Record<string, string>,
  body?: unknown,
): McpFetchResponse {
  const text = body === undefined ? "" : JSON.stringify(body)
  const bytes = text === "" ? new Uint8Array(0) : new TextEncoder().encode(text)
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

const serverUrl = "https://notes.example/mcp"

const resourceMetadata = {
  resource: serverUrl,
  authorization_servers: ["https://auth.example"],
  scopes_supported: ["notes.read"],
}

const authMetadata = {
  issuer: "https://auth.example",
  authorization_endpoint: "https://auth.example/authorize",
  token_endpoint: "https://auth.example/token",
  registration_endpoint: "https://auth.example/register",
  code_challenge_methods_supported: ["S256"],
  token_endpoint_auth_methods_supported: ["client_secret_post", "none"],
}

function oauthServer(over: { challenge?: string } = {}) {
  const requests: { readonly url: string; readonly method: string; readonly body?: unknown }[] = []
  const fetch: McpFetch = async (url, init) => {
    const body =
      init.body === undefined
        ? undefined
        : (JSON.parse(new TextDecoder().decode(init.body)) as unknown)
    requests.push({ url, method: init.method, ...(body === undefined ? {} : { body }) })
    if (url === serverUrl) {
      return respond(401, {
        "www-authenticate":
          over.challenge ??
          `Bearer resource_metadata="https://notes.example/.well-known/oauth-protected-resource/mcp", scope="notes.read notes.write"`,
      })
    }
    if (url === "https://notes.example/.well-known/oauth-protected-resource/mcp") {
      return respond(200, {}, resourceMetadata)
    }
    if (url === "https://auth.example/.well-known/oauth-authorization-server") {
      return respond(200, {}, authMetadata)
    }
    if (url === "https://auth.example/register") {
      return respond(
        201,
        {},
        {
          client_id: "client-1",
          client_secret: "secret",
          token_endpoint_auth_method: "client_secret_post",
        },
      )
    }
    return respond(404, {})
  }
  return { fetch, requests }
}

describe("MCP OAuth discovery", () => {
  it("builds the well-known URLs in the order the MCP spec gives", () => {
    expect(resourceMetadataUrls(serverUrl)).toEqual([
      "https://notes.example/.well-known/oauth-protected-resource/mcp",
      "https://notes.example/.well-known/oauth-protected-resource",
    ])
    expect(authorizationMetadataUrls("https://auth.example/tenant")).toEqual([
      "https://auth.example/.well-known/oauth-authorization-server/tenant",
      "https://auth.example/tenant/.well-known/oauth-authorization-server",
      "https://auth.example/tenant/.well-known/openid-configuration",
    ])
  })

  it("reads the resource and authorization server and picks the scopes", async () => {
    const { fetch, requests } = oauthServer()
    const discovery = await discoverMcpOAuth({
      fetch,
      signal: new AbortController().signal,
      deadline,
      serverUrl,
      scopes: [],
      now: () => 42,
    })
    expect(discovery).toEqual({
      resource: serverUrl,
      resourceMetadataUrl: "https://notes.example/.well-known/oauth-protected-resource/mcp",
      authorizationServer: "https://auth.example",
      authorizationEndpoint: "https://auth.example/authorize",
      tokenEndpoint: "https://auth.example/token",
      registrationEndpoint: "https://auth.example/register",
      scopes: ["notes.read", "notes.write"],
      scopesSupported: ["notes.read"],
      tokenEndpointAuthMethods: ["client_secret_post", "none"],
      discoveredAt: 42,
    })
    expect(requests[0]).toMatchObject({ url: serverUrl, method: "POST" })
    expect(requests[1]?.method).toBe("GET")
    expect(requests[1]?.url).toBe("https://notes.example/.well-known/oauth-protected-resource/mcp")
  })

  it("uses the scopes the server definition names first and refuses a wrong resource", async () => {
    const { fetch } = oauthServer()
    const discovery = await discoverMcpOAuth({
      fetch,
      signal: new AbortController().signal,
      deadline,
      serverUrl,
      scopes: ["only.this"],
      now: () => 1,
    })
    expect(discovery.scopes).toEqual(["only.this"])
    const wrong = oauthServer({
      challenge:
        'Bearer resource_metadata="https://notes.example/.well-known/oauth-protected-resource/mcp"',
    })
    const wrongFetch: McpFetch = async (url, init) => {
      if (url === serverUrl) return wrong.fetch(url, init)
      if (url.includes("oauth-protected-resource")) {
        return respond(200, {}, { ...resourceMetadata, resource: "https://other.example/mcp" })
      }
      return wrong.fetch(url, init)
    }
    await expect(
      discoverMcpOAuth({
        fetch: wrongFetch,
        signal: new AbortController().signal,
        deadline,
        serverUrl,
        scopes: [],
        now: () => 1,
      }),
    ).rejects.toThrow(DiscoveryError)
  })

  it("registers a client and picks the first auth method it prefers", async () => {
    expect(preferredAuthMethod(["client_secret_post", "none"])).toBe("none")
    expect(preferredAuthMethod(["client_secret_post"])).toBe("client_secret_post")
    expect(preferredAuthMethod([])).toBe("client_secret_basic")
    const { fetch, requests } = oauthServer()
    const registration = await registerMcpOAuthClient({
      fetch,
      signal: new AbortController().signal,
      deadline,
      endpoint: "https://auth.example/register",
      name: "Notes",
      redirectUri: "https://dsh.example/connector-hub/oauth/callback",
      scopes: ["notes.read"],
      authMethod: "client_secret_post",
    })
    expect(registration).toEqual({
      clientId: "client-1",
      clientSecret: "secret",
      tokenEndpointAuthMethod: "client_secret_post",
    })
    expect(requests[0]?.body).toMatchObject({
      client_name: "DeepSeek Harness (Notes)",
      redirect_uris: ["https://dsh.example/connector-hub/oauth/callback"],
      token_endpoint_auth_method: "client_secret_post",
      scope: "notes.read",
    })
  })
})
