import type { Context } from "@deepseek-ai/cordis"
import { type ConnectorHub, HUB_SERVICE } from "../contract"

export function connectorHubOf(ctx: Context): ConnectorHub {
  const hub = ctx.get(HUB_SERVICE) as ConnectorHub | undefined
  if (hub === undefined) {
    throw new Error(`the "${HUB_SERVICE}" service is not available; inject it`)
  }
  return hub
}
