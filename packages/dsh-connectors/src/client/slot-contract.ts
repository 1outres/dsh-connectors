import type {
  ConnectionAttemptDetail,
  ConnectionProviderView,
  ConnectorJson,
  ConnectorText,
  EntryBlock,
  SourceItem,
} from "../contract"
import type { EntryView, HubPage, HubResult, PageSubject } from "../shared/hub-views"
import type { ConnectorIcon } from "./ConnectorIcon"
import type {
  BlockRow,
  Button,
  EmptyState,
  Group,
  NavRow,
  NoteRow,
  Row,
  Segmented,
  Select,
  StatusPill,
  Switch,
  Tag,
  TextInput,
} from "./ui"

export const SOURCE_INPUT_SLOT = "connectorHub.source.input"
export const ENTRY_SECTION_SLOT = "connectorHub.entry.section"
export const TARGET_SECTION_SLOT = "connectorHub.entry.targetSection"
export const ACCOUNT_SIGN_IN_SLOT = "connectorHub.account.signIn"
export const PAGE_NOTICES_SLOT = "connectorHub.page.notices"
export const INQUIRIES_NOTICE = "inquiries"

export interface ConnectorHubUi {
  readonly Row: typeof Row
  readonly NavRow: typeof NavRow
  readonly BlockRow: typeof BlockRow
  readonly NoteRow: typeof NoteRow
  readonly Group: typeof Group
  readonly Button: typeof Button
  readonly Switch: typeof Switch
  readonly Segmented: typeof Segmented
  readonly Select: typeof Select
  readonly TextInput: typeof TextInput
  readonly StatusPill: typeof StatusPill
  readonly Tag: typeof Tag
  readonly EmptyState: typeof EmptyState
  readonly ConnectorIcon: typeof ConnectorIcon
}

export interface SlotCommon {
  readonly ui: ConnectorHubUi
  text(text: ConnectorText): string
}

export interface SourceInputProps extends SlotCommon {
  readonly subject: PageSubject
  readonly page: HubPage
  readonly source: SourceItem
  choose(input: ConnectorJson): void
  cancel(): void
  explain(block: EntryBlock): string
}

export interface PageNoticesProps extends SlotCommon {
  readonly subject: PageSubject
  readonly page: HubPage
}

export interface EntrySectionProps extends SlotCommon {
  readonly subject: PageSubject
  readonly entry: EntryView
  setInput(input: ConnectorJson): Promise<HubResult>
}

export type AccountSignInStart =
  | { readonly services: readonly string[]; readonly label?: string }
  | { readonly connectionId: string; readonly label?: string }

export interface AccountSignInProps extends SlotCommon {
  readonly provider: ConnectionProviderView
  readonly attempt: ConnectionAttemptDetail | undefined
  begin(request: AccountSignInStart): Promise<void>
  submit(stepId: string, values: Readonly<Record<string, string>>): Promise<void>
  cancel(): Promise<void>
}
