import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { matrixProvider } from "../matrix/host/provider"

export const name = "connector-matrix-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerProvider(
        matrixProvider({
          fetchDownload: (url, init) => fetch(url, init),
          deadline: (ms) => AbortSignal.timeout(ms),
        }),
      ),
    "matrix: provider",
  )
}
