import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { lettucemeetProvider } from "../lettucemeet/host/provider"

export const name = "connector-lettucemeet-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerProvider(lettucemeetProvider()), "lettucemeet: provider")
}
