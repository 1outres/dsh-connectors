import type { ClientContext } from "./dsh"
import { type HubFace, publishFace } from "./face"
import { createHubClient } from "./feeds"
import { HUB_UI } from "./hub-ui"
import { en, ja } from "./i18n"
import { HUB_REMOTE, type HubRemote, remoteFaceOf } from "./remote"
import { createSlotSeats } from "./seats"
import { NAMESPACE, wireSlots, wireStyles } from "./wiring"

export type { EntryView, HubPage, PageSubject } from "../shared/hub-views"
export { ConnectorAccountsPage } from "./accounts/AccountsPage"
export type { RemoteResult, StreamHandle } from "./dsh"
export type { HubFace } from "./face"
export { type FollowOptions, followStream } from "./follow"
export type { Observable } from "./observable"
export { ConnectorTargetPage, type ConnectorTargetPageProps } from "./pages/ConnectorsSettings"
export * from "./slot-contract"

export const inject = ["slots", "locale", "remote", "connection"]

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NAMESPACE, { en, ja }), "connector-hub: dictionaries")
  wireStyles(ctx)
  const mounted = ctx.remote.$mount(HUB_REMOTE)
  ctx.effect(() => () => mounted.then((unmount) => unmount()), "connector-hub: Remote")
  const remote: Promise<HubRemote> = mounted.then(() => ({
    connectorHubEntries: remoteFaceOf(ctx, "connectorHubEntries"),
    connectorHubAccounts: remoteFaceOf(ctx, "connectorHubAccounts"),
    connectorHubAsks: remoteFaceOf(ctx, "connectorHubAsks"),
    connectorHubMcp: remoteFaceOf(ctx, "connectorHubMcp"),
    connectorHubInquiries: remoteFaceOf(ctx, "connectorHubInquiries"),
  }))
  const face: HubFace = {
    client: createHubClient({
      remote,
      generation: ctx.connection.generation,
      origin: () => window.location.origin,
    }),
    seats: createSlotSeats(),
    ui: HUB_UI,
    t: ctx.locale.bind(NAMESPACE),
    text: (text) => ctx.locale.resolveText({ ...text }),
  }
  ctx.effect(() => publishFace(face), "connector-hub: page face")
  wireSlots(ctx, face)
}
