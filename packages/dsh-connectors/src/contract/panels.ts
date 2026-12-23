import type { ConnectorIcon, ConnectorStatus } from "./definition"
import type { ConnectorJson, ConnectorText, Disposer } from "./json"
import type { TargetRef } from "./targets"

export const MAX_PANEL_STREAMS = 8

export interface PanelView {
  readonly entryId: string
  readonly connector: string
  readonly title: ConnectorText
  readonly icon: ConnectorIcon
  readonly presentation: "side" | "popover"
  readonly streams: readonly string[]
  readonly status?: ConnectorStatus
}

export interface PanelOpenRequest {
  readonly target: TargetRef
  readonly entryId: string
  readonly stream: string
  readonly uplink: AsyncIterable<ConnectorJson>
  readonly signal: AbortSignal
}

export interface ConnectorPanels {
  list(target: TargetRef): readonly PanelView[]
  open(request: PanelOpenRequest): AsyncIterable<ConnectorJson>
  subscribe(listener: (target: TargetRef) => void): Disposer
}
