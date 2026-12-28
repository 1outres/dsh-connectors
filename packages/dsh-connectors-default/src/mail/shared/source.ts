import type {
  ConnectorConnection,
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorSettingValues,
  ConnectorText,
} from "@loutres/dsh-connectors/contract"
import type { ConnectorSender } from "./senders"

export interface SenderRecipient {
  readonly address: string
  readonly name?: string
  readonly messages: number
}

export interface SenderRecipients {
  readonly scanned: number
  readonly recipients: readonly SenderRecipient[]
}

export interface SenderRecipientsLookup<H> {
  readonly connection: ConnectorConnection<H>
  readonly limit: number
  readonly signal: AbortSignal
}

export interface SenderRecipientsSource<H = unknown> {
  readonly kind: "email"
  readonly verification: ConnectorText
  recipients(lookup: SenderRecipientsLookup<H>): Promise<SenderRecipients>
}

export interface EventWithSender extends ConnectorEvent {
  readonly sender?: ConnectorSender
}

export interface MailPoll {
  readonly events: readonly EventWithSender[]
  readonly cursor: ConnectorJson
  readonly gap?: string
}

export interface MailEventSource<H = unknown> {
  readonly kinds: ConnectorEventSource<H>["kinds"]
  readonly urgency: ConnectorEventSource<H>["urgency"]
  readonly intervalMs: number
  poll(
    source: {
      readonly connection: ConnectorConnection<H>
      readonly signal: AbortSignal
      readonly settings: ConnectorSettingValues
    },
    cursor: ConnectorJson | undefined,
  ): Promise<MailPoll>
}

export interface SenderScreen {
  admits(sender: ConnectorSender): boolean
  note(): string | undefined
}

export interface SenderAccess {
  screen(): SenderScreen
  require(sender: ConnectorSender, item: string): void
}

export interface SenderPolicyAccess {
  senders(connectionId: string): SenderAccess
}

export interface SenderEventAccess {
  events<H>(source: MailEventSource<H>, connectorId: string): ConnectorEventSource<H>
}

export interface MailSenders extends SenderPolicyAccess, SenderEventAccess {}
