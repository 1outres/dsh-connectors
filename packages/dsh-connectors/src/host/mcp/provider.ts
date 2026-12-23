import type {
  ConnectionProvider,
  CredentialCheck,
  CredentialConnectionProvider,
  CredentialOpened,
  CredentialVerification,
  OAuthClientRegistration,
  OAuthClientRule,
  OAuthConnectionProvider,
  SecretConnectionProvider,
  SecretOpened,
} from "../../contract"
import { MAX_SECRET_FIELD_LENGTH } from "../../contract"
import { type McpHttpAccess, type McpSecretAccess, mcpCredentialAccess } from "../../mcp/auth"
import {
  MCP_CALL_TIMEOUT_MS,
  MCP_CLIENT_INFO,
  MCP_LIST_TIMEOUT_MS,
  MCP_MAX_RESPONSE_BYTES,
  MCP_START_TIMEOUT_MS,
} from "../../mcp/constants"
import { preferredAuthMethod, registerMcpOAuthClient } from "../../mcp/discovery"
import type { McpFetch } from "../../mcp/fetch"
import { createHttpTransport } from "../../mcp/http"
import { openMcpSession } from "../../mcp/session"
import type { McpOAuthDiscovery } from "../../shared/mcp-oauth"
import {
  MCP_ACCOUNT_TOKEN_MAX,
  type McpServerInput,
  mcpProviderIdOf,
} from "../../shared/mcp-server"
import { verifyFailureText } from "./texts"

export const MCP_TOKEN_FIELD = "token"

export interface McpProviderDeps {
  readonly fetch: McpFetch
  readonly deadline: (ms: number) => AbortSignal
}

async function checkToken(
  check: CredentialCheck,
  signal: AbortSignal,
  deadline: (ms: number) => AbortSignal,
): Promise<void> {
  const session = await openMcpSession({
    transport: createHttpTransport({
      sender: mcpCredentialAccess(check.http).sender,
      maxResponseBytes: MCP_MAX_RESPONSE_BYTES,
      timeoutMs: MCP_CALL_TIMEOUT_MS,
    }),
    deadline,
    clientInfo: MCP_CLIENT_INFO,
    timeouts: { start: MCP_START_TIMEOUT_MS, list: MCP_LIST_TIMEOUT_MS },
    signal,
  })
  await session.close()
}

function headerProvider(
  server: McpServerInput,
  transport: Extract<McpServerInput["transport"], { readonly kind: "http" }>,
  auth: Extract<McpServerInput["auth"], { readonly kind: "header" }>,
  deps: McpProviderDeps,
): CredentialConnectionProvider<McpHttpAccess> {
  return {
    kind: "credential",
    id: mcpProviderIdOf(server.id),
    name: server.name,
    identity: "named",
    services: [server.id],
    server: { kind: "fixed", url: transport.url },
    fields: [
      {
        key: MCP_TOKEN_FIELD,
        kind: "secret",
        label: { en: "Token", ja: "トークン" },
        help: {
          en: "The token this MCP server accepts. It is kept on the Host and never shown to the model.",
          ja: "この MCP サーバーが受け付けるトークンです。Host に保存され、モデルには渡りません。",
        },
        pattern: "^\\S+$",
        maxLength: MCP_ACCOUNT_TOKEN_MAX,
      },
    ],
    http: {
      secret: MCP_TOKEN_FIELD,
      authorization:
        auth.header.kind === "bearer"
          ? { kind: "bearer" }
          : { kind: "header", name: auth.header.name },
      rejected: [401],
    },
    async verify(check, signal): Promise<CredentialVerification> {
      try {
        await checkToken(check, signal, deps.deadline)
        return { ok: true }
      } catch (error) {
        return { ok: false, reason: verifyFailureText(error) }
      }
    },
    open(opened: CredentialOpened): McpHttpAccess {
      return mcpCredentialAccess(opened.http)
    },
  }
}

function secretProvider(
  server: McpServerInput,
  transport: Extract<McpServerInput["transport"], { readonly kind: "stdio" }>,
): SecretConnectionProvider<McpSecretAccess> {
  return {
    kind: "secret",
    id: mcpProviderIdOf(server.id),
    name: server.name,
    identity: "named",
    services: [server.id],
    fields: transport.accountEnv.map((name) => ({
      key: name,
      kind: "secret" as const,
      label: { en: name },
      maxLength: MAX_SECRET_FIELD_LENGTH,
    })),
    open(opened: SecretOpened): McpSecretAccess {
      return { kind: "secret", values: opened.values }
    },
  }
}

function clientRuleOf(
  server: McpServerInput,
  discovery: McpOAuthDiscovery,
  deps: McpProviderDeps,
): OAuthClientRule {
  const endpoint = discovery.registrationEndpoint
  if (endpoint === undefined) return { kind: "configured" }
  return {
    kind: "registered",
    register: (request, signal): Promise<OAuthClientRegistration> =>
      registerMcpOAuthClient({
        fetch: deps.fetch,
        signal,
        deadline: deps.deadline,
        endpoint,
        name: server.name,
        redirectUri: request.redirectUri,
        scopes: discovery.scopes,
        authMethod: preferredAuthMethod(discovery.tokenEndpointAuthMethods),
      }),
  }
}

function oauthProvider(
  server: McpServerInput,
  discovery: McpOAuthDiscovery,
  deps: McpProviderDeps,
): OAuthConnectionProvider {
  return {
    kind: "oauth",
    id: mcpProviderIdOf(server.id),
    name: server.name,
    identity: "named",
    services: [server.id],
    client: clientRuleOf(server, discovery, deps),
    oauth: {
      authorizationEndpoint: discovery.authorizationEndpoint,
      tokenEndpoint: discovery.tokenEndpoint,
      ...(discovery.revocationEndpoint === undefined
        ? {}
        : { revocationEndpoint: discovery.revocationEndpoint }),
      identityScopes: [...discovery.scopes],
      authorizationParameters: { resource: discovery.resource },
      tokenParameters: { resource: discovery.resource },
    },
  }
}

export function createMcpProvider(
  server: McpServerInput,
  discovery: McpOAuthDiscovery | undefined,
  deps: McpProviderDeps,
): ConnectionProvider | undefined {
  if (server.transport.kind === "stdio") {
    if (server.auth.kind !== "none") {
      throw new Error("a stdio MCP server has no auth; put its secrets in the environment")
    }
    if (server.transport.accountEnv.length === 0) return undefined
    return secretProvider(server, server.transport)
  }
  switch (server.auth.kind) {
    case "none":
      return undefined
    case "header":
      return headerProvider(server, server.transport, server.auth, deps)
    case "oauth":
      if (discovery === undefined) {
        throw new Error(`the authorization server of "${server.name}" has not been found yet`)
      }
      return oauthProvider(server, discovery, deps)
  }
}
