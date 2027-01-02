import type {
  CapabilityKey,
  ConnectorAccountRule,
  ConnectorIcon,
  ConnectorJson,
  ConnectorReadiness,
  ConnectorScope,
  ConnectorSettingField,
  ConnectorSettingValue,
  ConnectorSettingValues,
  ConnectorText,
  EntryBlock,
  EntryValues,
  InquiryChoice,
  InquiryContext,
  Permission,
  ProcessConsentRequest,
  ResolvedSwitch,
  SessionClass,
  SettingChoices,
  SourceItem,
  TargetOverride,
  TargetRef,
  TargetView,
} from "../contract"

export type PageSubject =
  | { readonly kind: "global"; readonly targetKind: string }
  | { readonly kind: "target"; readonly target: TargetRef }

export interface TargetKindView {
  readonly id: string
  readonly name: ConnectorText
  readonly ownsScope: boolean
  readonly sessionClasses?: readonly SessionClass[]
}

export interface HubOverview {
  readonly kinds: readonly TargetKindView[]
  readonly targets: readonly TargetView[]
  readonly sources: readonly SourceItem[]
  readonly version?: string
}

export interface ToolView {
  readonly name: string
  readonly toolName: string
  readonly description: string
  readonly permission: Permission
  readonly readOnly: boolean
}

export interface DefinitionView {
  readonly id: string
  readonly name: ConnectorText
  readonly description: ConnectorText
  readonly icon: ConnectorIcon
  readonly settings: readonly ConnectorSettingField[]
  readonly accounts?: ConnectorAccountRule
  readonly tools: readonly ToolView[]
  readonly capabilities: readonly CapabilityKey[]
  readonly hint?: ConnectorText
}

export type EntryState =
  | { readonly kind: "built"; readonly definition: DefinitionView }
  | { readonly kind: "source-missing" }
  | { readonly kind: "problem"; readonly problem: ConnectorText; readonly unfinished?: true }

export interface EntryView {
  readonly id: string
  readonly source: string
  readonly connector?: string
  readonly input: ConnectorJson
  readonly summary?: string
  readonly title?: ConnectorText
  readonly scope: ConnectorScope
  readonly createdAt: number
  readonly state: EntryState
  readonly switch: ResolvedSwitch
  readonly blocks: readonly EntryBlock[]
  readonly active: boolean
  readonly base: EntryValues
  readonly initially: Readonly<Record<string, boolean>>
  readonly override?: TargetOverride
  readonly values: EntryValues
  readonly readiness?: ConnectorReadiness
  readonly consents: readonly ProcessConsentRequest[]
}

export type CatalogChoiceState =
  | { readonly kind: "available" }
  | { readonly kind: "added" }
  | { readonly kind: "added-elsewhere"; readonly targets: readonly TargetView[] }
  | { readonly kind: "unmet"; readonly block: EntryBlock }

export interface CatalogChoice {
  readonly id: string
  readonly name: ConnectorText
  readonly description: ConnectorText
  readonly icon: ConnectorIcon
  readonly accounts?: ConnectorAccountRule
  readonly state: CatalogChoiceState
}

export interface HubPage {
  readonly subject: PageSubject
  readonly target?: TargetView
  readonly entries: readonly EntryView[]
  readonly catalog: readonly CatalogChoice[]
  readonly version?: string
}

export type EntryEdit =
  | { readonly kind: "switch"; readonly on: boolean }
  | { readonly kind: "switch-reset" }
  | { readonly kind: "accounts"; readonly accounts: readonly string[] }
  | { readonly kind: "accounts-reset" }
  | { readonly kind: "setting"; readonly key: string; readonly value: ConnectorSettingValue }
  | { readonly kind: "setting-reset"; readonly key: string }
  | {
      readonly kind: "permission"
      readonly tool: string
      readonly account?: string
      readonly permission: Permission
    }
  | { readonly kind: "permission-reset"; readonly tool: string; readonly account?: string }

export interface NewEntryRequest {
  readonly source: { readonly id: string; readonly input: ConnectorJson }
  readonly scope: ConnectorScope
  readonly accounts: readonly string[]
  readonly settings: ConnectorSettingValues
  readonly permissions: Readonly<Record<string, Permission>>
  readonly initially?: Readonly<Record<string, boolean>>
}

export type HubResult =
  | { readonly ok: true; readonly entryId: string }
  | { readonly ok: false; readonly problem: ConnectorText }

export interface AskView {
  readonly id: string
  readonly toolName: string
  readonly args: ConnectorJson
  readonly connector: ConnectorText
  readonly account?: string
  readonly title: string
  readonly fields: readonly { readonly label: string; readonly value: string }[]
  readonly body?: string
}

export interface AsksSnapshot {
  readonly asks: readonly AskView[]
}

export interface InquiryView {
  readonly id: string
  readonly title: ConnectorText
  readonly body: string
  readonly choices: readonly InquiryChoice[]
  readonly context: InquiryContext
  readonly createdAt: number
  readonly expiresAt: number
}

export interface InquiriesSnapshot {
  readonly inquiries: readonly InquiryView[]
}

export type InquiryReply =
  { readonly ok: true } | { readonly ok: false; readonly problem: ConnectorText }

export type SettingChoicesAccount = {
  readonly connectionId: string
  readonly label: string
} & (
  | { readonly ok: true; readonly choices: SettingChoices }
  | { readonly ok: false; readonly problem: ConnectorText }
)

export interface SettingChoicesView {
  readonly accounts: readonly SettingChoicesAccount[]
}
