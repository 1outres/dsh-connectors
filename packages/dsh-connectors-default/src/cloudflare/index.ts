import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import type { CloudflareConfig } from "./host/config"
import { cloudflareConnector } from "./host/connector"

export const name = "connector-cloudflare"

export const inject = ["connectorHub"]

export { Config } from "./host/config"

export function apply(ctx: Context, config: CloudflareConfig): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerConnector(
        cloudflareConnector({
          maxUploadBytes: config.uploads.maxBytes,
          maxDownloadBytes: config.downloads.maxBytes,
        }),
      ),
    "cloudflare: connector",
  )
}
