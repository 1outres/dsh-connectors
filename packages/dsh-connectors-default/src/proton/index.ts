import { randomUUID } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { mailRuntimeOf } from "../mail/service"
import { protonConnector } from "./host/proton/connector"

export const name = "connector-proton"

export const inject = ["connectorHub", "connectorDefaultMail"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  const senders = mailRuntimeOf(ctx).senders
  ctx.effect(
    () =>
      hub.registerConnector(
        protonConnector({ now: () => Date.now(), newId: () => randomUUID(), senders }),
      ),
    "proton: connector",
  )
}
