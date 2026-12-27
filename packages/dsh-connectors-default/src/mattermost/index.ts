import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import type { MattermostConfig } from "./host/config"
import { mattermostConnector } from "./host/connector"

export const name = "connector-mattermost"

export const inject = ["connectorHub"]

export { Config } from "./host/config"

export function apply(ctx: Context, config: MattermostConfig): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerConnector(
        mattermostConnector({
          maxUploadBytes: config.uploads.maxBytes,
          maxDownloadBytes: config.downloads.maxBytes,
        }),
      ),
    "mattermost: connector",
  )
}
