import { createHash } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { githubConnector } from "./host/connector"

export const name = "connector-github"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerConnector(
        githubConnector({
          now: () => Date.now(),
          digest: (value) => createHash("sha256").update(value).digest("hex"),
        }),
      ),
    "github: connector",
  )
}
