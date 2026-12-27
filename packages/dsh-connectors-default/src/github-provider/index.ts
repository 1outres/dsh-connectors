import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { githubProvider } from "../github/host/provider"

export const name = "connector-github-provider"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerProvider(
        githubProvider({
          fetch: (url, init) => fetch(url, init),
          deadline: (ms) => AbortSignal.timeout(ms),
        }),
      ),
    "github: provider",
  )
}
