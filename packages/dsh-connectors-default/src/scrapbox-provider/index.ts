import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { scrapboxProvider } from "../scrapbox/host/provider"

export const name = "connector-scrapbox-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerProvider(scrapboxProvider()), "scrapbox: provider")
}
