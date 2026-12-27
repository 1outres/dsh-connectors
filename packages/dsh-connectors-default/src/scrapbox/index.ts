import { randomBytes } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { scrapboxConnector } from "./host/connector"

export const name = "connector-scrapbox"

export const inject = ["connectorHub"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () =>
      hub.registerConnector(
        scrapboxConnector({ newLineId: () => randomBytes(12).toString("hex") }),
      ),
    "scrapbox: connector",
  )
}
