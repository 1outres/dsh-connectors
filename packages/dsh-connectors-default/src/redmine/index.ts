import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import type { RedmineConfig } from "./host/config"
import { redmineConnector } from "./host/connector"

export const name = "connector-redmine"

export const inject = ["connectorHub"]

export { Config } from "./host/config"

export function apply(ctx: Context, config: RedmineConfig): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerConnector(
        redmineConnector({
          maxUploadBytes: config.uploads.maxBytes,
          maxDownloadBytes: config.downloads.maxBytes,
        }),
      ),
    "redmine: connector",
  )
}
