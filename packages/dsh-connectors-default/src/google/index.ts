import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { GOOGLE_DEV_WARNING, type GoogleConfig, googleEndpointsOf } from "./host/config"
import { googleProvider } from "./host/provider"

export const name = "connector-google"

export const inject = ["connectorHub"]

export { Config } from "./host/config"

export function apply(ctx: Context, config: GoogleConfig): void {
  const endpoints = googleEndpointsOf(config)
  if (endpoints.development) {
    ctx.logger.warn(GOOGLE_DEV_WARNING(config.development.googleOrigin.trim()))
  }
  const hub = connectorHubOf(ctx)
  const fetchJson = (
    url: string,
    init: { headers: Readonly<Record<string, string>>; signal: AbortSignal },
  ) => fetch(url, init)
  ctx.effect(() => hub.registerProvider(googleProvider(endpoints, fetchJson)), "google: provider")
}
