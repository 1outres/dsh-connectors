import type { ConnectorDefinition, OAuthAccess } from "@loutres/dsh-connectors/contract"
import type { MailSenders } from "../../mail/shared/source"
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

const ICON = { kind: "builtin", name: "connector" } as const

export function gmailConnector(
  google: Google,
  senders: MailSenders,
): ConnectorDefinition<OAuthAccess, undefined> {
  return {
    id: "gmail",
    name: { en: "Gmail" },
    description: {
      en: "Read, label and draft email as the bot's Google accounts; sending, replying, forwarding, trash and filters ask you first.",
      ja: "ボットの Google アカウントとしてメールを読み、ラベルを付け、下書きします。送信・返信・転送・ゴミ箱・フィルタは先に確認します。",
    },
    icon: ICON,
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
      en: "Read calendars, check free time and keep personal events as the bot's Google accounts; anything guests see asks you first.",
      ja: "ボットの Google アカウントとして予定を読み、空き時間を調べ、参加者のいない予定を管理します。参加者に届く操作は先に確認します。",
    },
    icon: ICON,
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
      en: "Search, read and save files of the bot's Google Drive in My Drive, the files shared with it and the shared drives; changing files other people can see, sharing and the trash ask you first.",
      ja: "ボットの Google アカウントの Google ドライブを、マイドライブ・共有アイテム・共有ドライブから検索し、読み、保存します。ほかの人も見られるファイルの変更・共有・ゴミ箱は先に確認します。",
    },
    icon: ICON,
    sessions: { bot: "working" },
    accounts: { kind: "oauth", provider: GOOGLE_PROVIDER, scopes: [...DRIVE_SCOPES] },
    tools: driveTools(google, limits),
  }
}
