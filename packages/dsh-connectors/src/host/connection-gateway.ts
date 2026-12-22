import type {
  ConnectionInfo,
  ConnectorAccountRule,
  ConnectorConnection,
  ConnectorText,
  Disposer,
} from "../contract"

export type OpenedConnection =
  | {
      readonly ok: true
      readonly connection: ConnectorConnection<unknown>
      release(): Promise<void>
    }
  | { readonly ok: false; readonly reason: ConnectorText }

export interface ConnectionGateway {
  info(connectionId: string): ConnectionInfo | undefined
  usable(rule: ConnectorAccountRule, connectionIds: readonly string[]): readonly string[]
  open(
    connectionId: string,
    rule: ConnectorAccountRule,
    signal: AbortSignal,
  ): Promise<OpenedConnection>
  subscribe(listener: () => void): Disposer
}
