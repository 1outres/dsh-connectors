import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { outlineProvider } from "../outline/host/provider"

export const name = "connector-outline-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerProvider(
        outlineProvider({
          fetchUpload: (url, init) => fetch(url, init),
          fetchDownload: (url, init) => fetch(url, init),
          deadline: (ms) => AbortSignal.timeout(ms),
        }),
      ),
    "outline: provider",
  )
}
