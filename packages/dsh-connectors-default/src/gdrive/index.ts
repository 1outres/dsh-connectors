import { randomUUID } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import {
  GOOGLE_DEV_WARNING,
  type GoogleConfig,
  googleDriveLimitsOf,
  googleEndpointsOf,
} from "../google/host/config"
import { driveConnector } from "../google/host/connectors"
import { createGoogle } from "../google/host/google"

export const name = "connector-gdrive"

export const inject = ["connectorHub"]

export { Config } from "../google/host/config"

export function apply(ctx: Context, config: GoogleConfig): void {
  const endpoints = googleEndpointsOf(config)
  if (endpoints.development) {
    ctx.logger.warn(GOOGLE_DEV_WARNING(config.development.googleOrigin.trim()))
  }
  const google = createGoogle(endpoints, () => randomUUID())
  const hub = connectorHubOf(ctx)
  ctx.effect(
    () => hub.registerConnector(driveConnector(google, googleDriveLimitsOf(config))),
    "gdrive: connector",
  )
}
