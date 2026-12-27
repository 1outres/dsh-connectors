import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { lettucemeetConnector } from "./host/connector"

export const name = "connector-lettucemeet"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerConnector(lettucemeetConnector()), "lettucemeet: connector")
}
