import { randomUUID } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import type { MatrixConfig } from "./host/config"
import { matrixConnector } from "./host/connector"

export const name = "connector-matrix"

export const inject = ["connectorHub"]

export { Config } from "./host/config"

export function apply(ctx: Context, config: MatrixConfig): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerConnector(
        matrixConnector({
          maxUploadBytes: config.uploads.maxBytes,
          maxDownloadBytes: config.downloads.maxBytes,
          now: Date.now,
          newId: () => randomUUID(),
        }),
      ),
    "matrix: connector",
  )
}
