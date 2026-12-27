import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { linearProvider } from "../linear/host/provider"

export const name = "connector-linear-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerProvider(linearProvider()), "linear: provider")
}
