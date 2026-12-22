import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import type { OutlineConfig } from "./host/config"
import { outlineConnector } from "./host/connector"

export const name = "connector-outline"

export const inject = ["connectorHub"]

export { Config } from "./host/config"

export function apply(ctx: Context, config: OutlineConfig): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerConnector(
        outlineConnector({
          maxUploadBytes: config.uploads.maxBytes,
          maxDownloadBytes: config.downloads.maxBytes,
        }),
      ),
    "outline: connector",
  )
}
