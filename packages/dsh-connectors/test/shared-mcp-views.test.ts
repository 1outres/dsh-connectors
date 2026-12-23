import { describe, expect, it } from "vitest"
import type { McpServerInput, McpSourceState } from "../src/shared/mcp-server"
import { mcpEntryViewOf, mcpLoadPlaceOf } from "../src/shared/mcp-views"

const http = (auth: McpServerInput["auth"] = { kind: "none" }): McpServerInput => ({
  id: "notes",
  name: "Notes",
  transport: { kind: "http", url: "https://notes.example/mcp" },
  auth,
})

const stdio: McpServerInput = {
  id: "files",
  name: "Files",
  transport: { kind: "stdio", command: "node", args: ["server.js"], env: {}, accountEnv: [] },
  auth: { kind: "none" },
}

const stateOf = (input: McpServerInput, over: Partial<McpSourceState> = {}): McpSourceState => ({
  config: { id: input.id, transport: input.transport, auth: input.auth },
  phase: "draft",
  ...over,
})

describe("where the tools of an MCP server load from", () => {
  it("is the server itself, an account, or a target that can run programs", () => {
    expect(mcpLoadPlaceOf(http())).toBe("server")
    expect(mcpLoadPlaceOf(http({ kind: "header", header: { kind: "bearer" } }))).toBe("account")
    expect(mcpLoadPlaceOf(http({ kind: "oauth", scopes: [] }))).toBe("account")
    expect(mcpLoadPlaceOf(stdio)).toBe("target")
  })
})

describe("the view of an MCP entry", () => {
  it("shows a draft without tools and without a provider when it needs no account", () => {
    expect(mcpEntryViewOf("e1", http(), stateOf(http()))).toEqual({
      entryId: "e1",
      serverId: "notes",
      name: "Notes",
      transport: "http",
      auth: "none",
      load: "server",
      phase: "draft",
    })
  })

  it("names the provider, the scopes and the authorization server of an OAuth server", () => {
    const input = http({ kind: "oauth", scopes: [] })
    const view = mcpEntryViewOf(
      "e1",
      input,
      stateOf(input, {
        oauth: {
          resource: "https://notes.example/mcp",
          resourceMetadataUrl: "https://notes.example/.well-known/oauth-protected-resource",
          authorizationServer: "https://auth.example",
          authorizationEndpoint: "https://auth.example/authorize",
          tokenEndpoint: "https://auth.example/token",
          scopes: ["notes.read"],
          scopesSupported: ["notes.read"],
          tokenEndpointAuthMethods: ["none"],
          discoveredAt: 5,
        },
      }),
    )
    expect(view).toMatchObject({
      provider: "mcp-notes",
      load: "account",
      oauth: { authorizationServer: "https://auth.example", scopes: ["notes.read"] },
    })
  })

  it("names the secret provider of a stdio server that reads account variables", () => {
    const input: McpServerInput = {
      id: "files",
      name: "Files",
      transport: {
        kind: "stdio",
        command: "node",
        args: ["server.js"],
        env: {},
        accountEnv: ["API_TOKEN"],
      },
      auth: { kind: "none" },
    }
    expect(mcpEntryViewOf("e1", input, stateOf(input))).toMatchObject({
      transport: "stdio",
      load: "target",
      provider: "mcp-files",
    })
  })

  it("lists loaded tools without their schemas", () => {
    const view = mcpEntryViewOf(
      "e1",
      stdio,
      stateOf(stdio, {
        phase: "changed",
        tools: [
          {
            mcpName: "Read Note",
            name: "read_note",
            description: "Read a note",
            inputSchema: { type: "object" },
            annotations: { readOnlyHint: true },
            permission: "allow",
          },
          {
            mcpName: "bad",
            description: "Bad",
            inputSchema: { type: "object" },
            unusable: "no schema",
          },
        ],
      }),
    )
    expect(view.phase).toBe("changed")
    expect(view.tools).toEqual([
      {
        mcpName: "Read Note",
        name: "read_note",
        description: "Read a note",
        readOnly: true,
        permission: "allow",
      },
      { mcpName: "bad", description: "Bad", readOnly: false, unusable: "no schema" },
    ])
  })
})
