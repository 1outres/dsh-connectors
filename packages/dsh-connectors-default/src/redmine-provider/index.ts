import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { redmineProvider } from "../redmine/host/provider"

export const name = "connector-redmine-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerProvider(redmineProvider()), "redmine: provider")
}
