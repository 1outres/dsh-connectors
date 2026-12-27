import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { cloudflareProvider } from "../cloudflare/host/provider"

export const name = "connector-cloudflare-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerProvider(cloudflareProvider()), "cloudflare: provider")
}
