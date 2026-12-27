import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { mattermostProvider } from "../mattermost/host/provider"

export const name = "connector-mattermost-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerProvider(mattermostProvider()), "mattermost: provider")
}
