import { randomUUID } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { createOwnChanges } from "../google/host/calendar/own"
import { GOOGLE_DEV_WARNING, type GoogleConfig, googleEndpointsOf } from "../google/host/config"
import { calendarConnector } from "../google/host/connectors"
import { createGoogle } from "../google/host/google"

export const name = "connector-gcal"

export const inject = ["connectorHub"]

export { Config } from "../google/host/config"

const OWN_CHANGES_MS = 30 * 60_000

export function apply(ctx: Context, config: GoogleConfig): void {
  const endpoints = googleEndpointsOf(config)
  if (endpoints.development) {
    ctx.logger.warn(GOOGLE_DEV_WARNING(config.development.googleOrigin.trim()))
  }
  const google = createGoogle(endpoints, () => randomUUID())
  const own = createOwnChanges(Date.now, OWN_CHANGES_MS)
  const hub = connectorHubOf(ctx)
  ctx.effect(() => hub.registerConnector(calendarConnector(google, own)), "gcal: connector")
}
