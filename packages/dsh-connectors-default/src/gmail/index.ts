import { randomUUID } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { GOOGLE_DEV_WARNING, type GoogleConfig, googleEndpointsOf } from "../google/host/config"
import { gmailConnector } from "../google/host/connectors"
import { createGoogle } from "../google/host/google"
import { mailRuntimeOf } from "../mail/service"

export const name = "connector-gmail"

export const inject = ["connectorHub", "connectorDefaultMail"]

export { Config } from "../google/host/config"

export function apply(ctx: Context, config: GoogleConfig): void {
  const endpoints = googleEndpointsOf(config)
  if (endpoints.development) {
    ctx.logger.warn(GOOGLE_DEV_WARNING(config.development.googleOrigin.trim()))
  }
  const google = createGoogle(endpoints, () => randomUUID())
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () => hub.registerConnector(gmailConnector(google, mailRuntimeOf(ctx).senders)),
    "gmail: connector",
  )
}
