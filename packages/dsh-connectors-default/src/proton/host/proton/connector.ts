import type { ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import protonSvg from "../../../../rows/proton/icon.svg"
import { svgIcon } from "../../../kit/icons"
import {
  createSentDrafts,
  createSentMessages,
  type FolderPolicy,
  type MailAccount,
  type MailServerError,
  type MailServerProblem,
  type MailToolsOptions,
  mailEvents,
  mailSenders,
  mailTools,
} from "../../../mail/entries/imap"
import { protonSender } from "../../../mail/library"
import type { MailSenders, SenderRecipientsSource } from "../../../mail/shared/source"
import { PROTON_CONNECTOR, PROTON_NAME, PROTON_PROVIDER } from "../../shared/proton"

export const PROTON_FOLDERS: FolderPolicy = {
  inbox: "INBOX",
  sent: "Sent",
  drafts: "Drafts",
  trash: "Trash",
  spam: "Spam",
  archive: "Archive",
  allMail: "All Mail",
  labelPrefix: "Labels/",
  folderPrefix: "Folders/",
  stableIdHeader: "X-Pm-Internal-Id",
  selfReference: { kind: "stable-id", domain: "protonmail.internalid" },
  sentCopy: "server-saves",
}

const BRIDGE_ERRORS: Readonly<Record<MailServerProblem, (error: MailServerError) => string>> = {
  tls: () =>
    "Proton Mail Bridge did not offer TLS on its mail port, so nothing was sent. Another program may use the port; restart DSH.",
  certificate: () =>
    "Proton Mail Bridge showed another certificate than the one it exported. Another program may use its mail port; restart DSH.",
  login: () => "Proton Mail Bridge refused the login of this account. Sign the account in again.",
  connection: (error) =>
    `Proton Mail Bridge could not be reached on its mail port (${error.message}).`,
  server: (error) => `Proton Mail Bridge: ${error.message}`,
}

export const describeBridgeError = (error: MailServerError): string =>
  BRIDGE_ERRORS[error.problem](error)

export const PROTON_VERIFICATION = {
  en: "Mail whose sender Proton could not verify (DMARC for mail from outside Proton, Proton's own mark for mail inside it)",
  ja: "Proton が送信元を確認できなかったメール（Proton の外からのメールは DMARC、Proton の中のメールは Proton の印で確かめます）",
}

const SENT_KEEP_MS = 7 * 24 * 60 * 60_000
const SENT_LIMIT = 1000

export function protonSenderSource(senders: MailSenders): SenderRecipientsSource<MailAccount> {
  return mailSenders<MailAccount>({
    service: { id: PROTON_CONNECTOR, name: PROTON_NAME },
    folders: PROTON_FOLDERS,
    describeServerError: describeBridgeError,
    sender: protonSender,
    senderVerification: PROTON_VERIFICATION,
    senders,
  })
}

export interface ProtonConnectorDeps {
  now(): number
  newId(): string
  senders: MailSenders
}

export function protonConnector(
  deps: ProtonConnectorDeps,
): ConnectorDefinition<MailAccount, undefined> {
  const options: MailToolsOptions = {
    service: { id: PROTON_CONNECTOR, name: PROTON_NAME },
    folders: PROTON_FOLDERS,
    describeServerError: describeBridgeError,
    sender: protonSender,
    senderVerification: PROTON_VERIFICATION,
    senders: deps.senders,
    sent: createSentMessages({ now: deps.now, keepMs: SENT_KEEP_MS, limit: SENT_LIMIT }),
    sentDrafts: createSentDrafts({ now: deps.now, keepMs: SENT_KEEP_MS, limit: SENT_LIMIT }),
    now: deps.now,
    newId: deps.newId,
  }
  return {
    id: PROTON_CONNECTOR,
    name: { en: PROTON_NAME },
    description: {
      en: "Read, file, label and draft email with the connected Proton accounts, through Proton Mail Bridge on the Host; sending, replying, forwarding and deleting ask you first.",
      ja: "Host で動く Proton Mail Bridge を通して、接続した Proton アカウントでメールを読み、整理し、ラベルを付け、下書きします。送信・返信・転送・削除は先に確認します。",
    },
    icon: svgIcon(protonSvg),
    sessions: { bot: "main" },
    accounts: { kind: "managed", provider: PROTON_PROVIDER },
    tools: mailTools<MailAccount>(options),
    events: deps.senders.events(mailEvents<MailAccount>(options), PROTON_CONNECTOR),
  }
}
