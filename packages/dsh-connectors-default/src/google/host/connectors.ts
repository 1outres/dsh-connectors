import type { ConnectorDefinition, OAuthAccess } from "@loutres/dsh-connectors/contract"
import calendarSvg from "../../../rows/gcal/icon.svg"
import driveSvg from "../../../rows/gdrive/icon.svg"
import gmailSvg from "../../../rows/gmail/icon.svg"
import { svgIcon } from "../../kit/icons"
import type { MailSenders } from "../../mail/shared/source"
import { GMAIL_CONNECTOR } from "../shared/connectors"
import { calendarEvents } from "./calendar/events"
import type { OwnChanges } from "./calendar/own"
import { calendarTools } from "./calendar/tools"
import type { DriveLimits } from "./drive/limits"
import { driveTools } from "./drive/tools"
import { gmailEvents } from "./gmail/events"
import { gmailTools } from "./gmail/tools"
import type { Google } from "./google"
import { GOOGLE_PROVIDER } from "./provider"
import { CALENDAR_SCOPES, DRIVE_SCOPES, GMAIL_SCOPES } from "./scopes"

const GMAIL_ICON = svgIcon(gmailSvg)
const CALENDAR_ICON = svgIcon(calendarSvg)
const DRIVE_ICON = svgIcon(driveSvg)

export function gmailConnector(
  google: Google,
  senders: MailSenders,
): ConnectorDefinition<OAuthAccess, undefined> {
  return {
    id: GMAIL_CONNECTOR,
    name: { en: "Gmail" },
    description: {
      en: "Read, label and draft email with the connected Google accounts; sending, replying, forwarding, trash and filters ask you first.",
      ja: "接続した Google アカウントでメールを読み、ラベルを付け、下書きします。送信・返信・転送・ゴミ箱・フィルタは先に確認します。",
    },
    icon: GMAIL_ICON,
    sessions: { bot: "main" },
    accounts: { kind: "oauth", provider: GOOGLE_PROVIDER, scopes: [...GMAIL_SCOPES] },
    events: senders.events(gmailEvents(google), "gmail"),
    tools: gmailTools(google, senders),
  }
}

export function calendarConnector(
  google: Google,
  own: OwnChanges,
): ConnectorDefinition<OAuthAccess, undefined> {
  return {
    id: "gcal",
    name: { en: "Google Calendar" },
    description: {
      en: "Read calendars, check free time and keep personal events with the connected Google accounts; anything guests see asks you first.",
      ja: "接続した Google アカウントで予定を読み、空き時間を調べ、参加者のいない予定を管理します。参加者に届く操作は先に確認します。",
    },
    icon: CALENDAR_ICON,
    sessions: { bot: "working" },
    accounts: { kind: "oauth", provider: GOOGLE_PROVIDER, scopes: [...CALENDAR_SCOPES] },
    events: calendarEvents(google, own),
    tools: calendarTools(google, own),
  }
}

export function driveConnector(
  google: Google,
  limits: DriveLimits,
): ConnectorDefinition<OAuthAccess, undefined> {
  return {
    id: "gdrive",
    name: { en: "Google Drive" },
    description: {
      en: "Search, read and save files of the connected Google accounts in My Drive, the files shared with them and the shared drives; changing files other people can see, sharing and the trash ask you first.",
      ja: "接続した Google アカウントの Google ドライブを、マイドライブ・共有アイテム・共有ドライブから検索し、読み、保存します。ほかの人も見られるファイルの変更・共有・ゴミ箱は先に確認します。",
    },
    icon: DRIVE_ICON,
    sessions: { bot: "working" },
    accounts: { kind: "oauth", provider: GOOGLE_PROVIDER, scopes: [...DRIVE_SCOPES] },
    tools: driveTools(google, limits),
  }
}
