import type { ComponentType } from "react"
import { CATALOG_SOURCE } from "../shared/catalog"
import { MCP_SOURCE_ID } from "../shared/mcp-server"
import { type ClientContext, SLOT } from "./dsh"
import type { HubFace } from "./face"
import { IconConnectors } from "./icons"
import { InquiriesNotice, type InquiriesNoticeFace } from "./inquiries/InquiriesNotice"
import { McpInput, type McpInputFace } from "./mcp/McpInput"
import { McpSection, type McpSectionFace } from "./mcp/McpSection"
import { ApprovalDetail, type ApprovalDetailFace } from "./pages/ApprovalDetail"
import { CatalogPicker } from "./pages/CatalogPicker"
import { ConnectorsSettings, type ConnectorsSettingsFace } from "./pages/ConnectorsSettings"
import { SeatHost, type SeatHostFace } from "./seats"
import {
  ACCOUNT_SIGN_IN_SLOT,
  ENTRY_SECTION_SLOT,
  INQUIRIES_NOTICE,
  PAGE_NOTICES_SLOT,
  SOURCE_INPUT_SLOT,
  TARGET_SECTION_SLOT,
} from "./slot-contract"
import { HUB_CSS } from "./styles"

export const NAMESPACE = "connector-hub"
export const SETTINGS_SECTION = { id: "connector-hub", order: 60 } as const
export const SEAT_HOST_ID = "connector-hub.seats"
export const APPROVAL_DETAIL_PRIORITY = -1

export const SEAT_SLOTS = {
  [SOURCE_INPUT_SLOT]: { kind: "keyed", scope: "root" },
  [ENTRY_SECTION_SLOT]: { kind: "keyed", scope: "root" },
  [TARGET_SECTION_SLOT]: { kind: "keyed", scope: "root" },
  [ACCOUNT_SIGN_IN_SLOT]: { kind: "keyed", scope: "root" },
  [PAGE_NOTICES_SLOT]: { kind: "keyed", scope: "root" },
} as const

function register(
  ctx: ClientContext,
  slot: string,
  options: Record<string, unknown>,
  // biome-ignore lint/suspicious/noExplicitAny: -
  component: ComponentType<any>,
  label: string,
): void {
  ctx.effect(
    () =>
      ctx.slots.inject(slot, () =>
        ctx.slots.register({ name: slot, locale: NAMESPACE, ...options }, component),
      ),
    label,
  )
}

export function wireStyles(ctx: ClientContext): void {
  ctx.effect(() => {
    const tag = document.createElement("style")
    tag.dataset.plugin = NAMESPACE
    tag.textContent = HUB_CSS
    document.head.append(tag)
    return () => tag.remove()
  }, "connector-hub: stylesheet")
}

function SettingsIcon({ size }: { readonly size: number }) {
  return <IconConnectors size={size} />
}

export function wireSlots(ctx: ClientContext, face: HubFace): void {
  const t = ctx.locale.bind(NAMESPACE)
  register(
    ctx,
    SLOT.shellOverlay,
    { id: SEAT_HOST_ID, children: SEAT_SLOTS, inject: (): SeatHostFace => ({ seats: face.seats }) },
    SeatHost,
    "connector-hub: slot seats",
  )
  register(
    ctx,
    SLOT.settingsSection,
    {
      id: SETTINGS_SECTION.id,
      order: SETTINGS_SECTION.order,
      label: () => t("nav.connectors"),
      inject: (): ConnectorsSettingsFace => ({ face }),
    },
    ConnectorsSettings,
    "connector-hub: settings page",
  )
  register(
    ctx,
    SLOT.settingsSectionIcon,
    { id: SETTINGS_SECTION.id },
    SettingsIcon,
    "connector-hub: settings icon",
  )
  register(
    ctx,
    SOURCE_INPUT_SLOT,
    { key: CATALOG_SOURCE },
    CatalogPicker,
    "connector-hub: catalog picker",
  )
  register(
    ctx,
    SOURCE_INPUT_SLOT,
    { key: MCP_SOURCE_ID, inject: (): McpInputFace => ({ face }) },
    McpInput,
    "connector-hub: MCP form",
  )
  register(
    ctx,
    ENTRY_SECTION_SLOT,
    { key: MCP_SOURCE_ID, inject: (): McpSectionFace => ({ face }) },
    McpSection,
    "connector-hub: MCP section",
  )
  register(
    ctx,
    PAGE_NOTICES_SLOT,
    { key: INQUIRIES_NOTICE, inject: (): InquiriesNoticeFace => ({ face }) },
    InquiriesNotice,
    "connector-hub: inquiries",
  )
  ctx.effect(
    () =>
      ctx.slots.inject(SLOT.approvalDetail, () => {
        try {
          return ctx.slots.register(
            {
              name: SLOT.approvalDetail,
              priority: APPROVAL_DETAIL_PRIORITY,
              locale: NAMESPACE,
              inject: (): ApprovalDetailFace => ({ asks: face.client.asks }),
            },
            ApprovalDetail,
          )
        } catch (error) {
          console.error(
            `connector-hub: the approval detail was refused at priority ${APPROVAL_DETAIL_PRIORITY}, so approval cards show DSH's own detail`,
            error,
          )
          return () => {}
        }
      }),
    "connector-hub: approval card detail",
  )
}
