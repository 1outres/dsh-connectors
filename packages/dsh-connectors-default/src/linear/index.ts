import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { linearConnector } from "./host/connector"

export const name = "connector-linear"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerConnector(linearConnector()), "linear: connector")
}
