import type { OAuthClientAuthMethod } from "../contract"

export type McpOAuthDiscovery = {
  readonly resource: string
  readonly resourceMetadataUrl: string
  readonly authorizationServer: string
  readonly authorizationEndpoint: string
  readonly tokenEndpoint: string
  readonly registrationEndpoint?: string
  readonly revocationEndpoint?: string
  readonly scopes: readonly string[]
  readonly scopesSupported: readonly string[]
  readonly tokenEndpointAuthMethods: readonly OAuthClientAuthMethod[]
  readonly discoveredAt: number
}

export function oauthScopesOf(
  auth: { readonly kind: "oauth"; readonly scopes: readonly string[] },
  discovery: McpOAuthDiscovery | undefined,
): readonly string[] {
  if (auth.scopes.length > 0) return auth.scopes
  return discovery?.scopes ?? []
}
