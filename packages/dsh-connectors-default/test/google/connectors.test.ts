import type { ConnectorEventSource } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { createOwnChanges } from "../../src/google/host/calendar/own"
import { calendarConnector, driveConnector, gmailConnector } from "../../src/google/host/connectors"
import { GOOGLE_ENDPOINTS } from "../../src/google/host/endpoints"
import { createGoogle } from "../../src/google/host/google"
import { CALENDAR_SCOPES, DRIVE_SCOPES, GMAIL_SCOPES } from "../../src/google/host/scopes"
import type { MailSenders } from "../../src/mail/shared/source"
import { DRIVE_LIMITS } from "./support"

const google = createGoogle(GOOGLE_ENDPOINTS, () => "test-id")
const senders: MailSenders = {
  senders: () => {
    throw new Error("no sender access here")
  },
  events: <H>(source: ConnectorEventSource<H>): ConnectorEventSource<H> => source,
}

const SPEC = {
  gmail: {
    allow: [
      "search",
      "get_thread",
      "get_message",
      "get_attachment",
      "save_message",
      "list_labels",
      "modify_labels",
      "create_label",
      "update_label",
      "list_drafts",
      "get_draft",
      "create_draft",
      "update_draft",
      "list_filters",
    ],
    ask: [
      "send",
      "reply",
      "forward",
      "trash",
      "untrash",
      "delete_draft",
      "send_draft",
      "delete_label",
      "create_filter",
      "delete_filter",
    ],
  },
  gdrive: {
    allow: [
      "search",
      "list_folder",
      "get_file",
      "read_file",
      "read_spreadsheet",
      "list_drives",
      "list_permissions",
      "save_file",
      "create_folder",
      "create_document",
      "copy_file",
      "update_private_file",
      "move_private_file",
      "upload_file",
    ],
    ask: [
      "update_file",
      "move_file",
      "trash_file",
      "untrash_file",
      "share_file",
      "update_permission",
      "remove_permission",
    ],
  },
  gcal: {
    allow: [
      "list_calendars",
      "list_events",
      "get_event",
      "search_events",
      "freebusy",
      "create_personal_event",
      "update_personal_event",
    ],
    ask: ["create_event_with_attendees", "update_event", "delete_event", "respond"],
  },
} as const

const connectors = () => [
  gmailConnector(google, senders),
  calendarConnector(google, createOwnChanges(Date.now, 1)),
  driveConnector(google, DRIVE_LIMITS),
]

const permissionFor = (
  tool: {
    readonly permission: {
      readonly default: string
      readonly byTargetKind?: Readonly<Record<string, string>>
    }
  },
  kind: string,
) => tool.permission.byTargetKind?.[kind] ?? tool.permission.default

const toolOf = (
  connector:
    | ReturnType<typeof gmailConnector>
    | ReturnType<typeof calendarConnector>
    | ReturnType<typeof driveConnector>,
  name: string,
) => {
  const tool = connector.tools.find((item) => item.name === name)
  if (tool === undefined) throw new Error(`no tool ${name}`)
  return tool
}

describe("the Google connectors", () => {
  it("have the spec's tools and default permissions, and declare their accounts", () => {
    for (const connector of connectors()) {
      const spec = SPEC[connector.id as keyof typeof SPEC]
      const byPermission = (permission: string) =>
        connector.tools
          .filter((tool) => permissionFor(tool, "bot") === permission)
          .map((tool) => tool.name)
          .sort()
      expect(byPermission("allow")).toEqual([...spec.allow].sort())
      expect(byPermission("ask")).toEqual([...spec.ask].sort())
      expect(byPermission("disallow")).toEqual([])
      expect(connector.sessions).toEqual({ bot: connector.id === "gmail" ? "main" : "working" })
      expect(connector.icon).toEqual({ kind: "builtin", name: "connector" })
      expect(connector.preparation).toBeUndefined()
    }
    const all = connectors().flatMap((connector) => connector.tools.map((tool) => tool.name))
    for (const name of ["delete_message", "vacation", "send_as", "quick_add", "delete_calendar"]) {
      expect(all).not.toContain(name)
    }
    const gmail = gmailConnector(google, senders)
    const gcal = calendarConnector(google, createOwnChanges(Date.now, 1))
    const gdrive = driveConnector(google, DRIVE_LIMITS)
    for (const tool of [
      "reply",
      "forward",
      "trash",
      "untrash",
      "delete_draft",
      "send_draft",
      "delete_label",
      "delete_filter",
    ]) {
      expect(toolOf(gmail, tool).snapshot).toBeTypeOf("function")
    }
    expect(toolOf(gmail, "send_draft").recheck).toBeTypeOf("function")
    expect(toolOf(gmail, "save_message").requires).toEqual(["files.write"])
    expect(toolOf(gmail, "save_message").description).toContain("gmail_get_message")
    expect(toolOf(gmail, "get_message").description).toContain("It is not marked as read.")
    expect(toolOf(gmail, "create_draft").description).toBe(
      "Save a draft (plain text). It is not sent: the user sends it from Gmail, or you send it with gmail_send_draft (asks first; the draft is removed after sending).",
    )
    expect(toolOf(gmail, "send").description).toContain(
      "To send a saved draft, use gmail_send_draft instead of sending a copy.",
    )
    expect(toolOf(gmail, "send").requires).toEqual(["files.read"])
    for (const tool of ["update_event", "delete_event", "respond"]) {
      expect(toolOf(gcal, tool).snapshot).toBeTypeOf("function")
    }
    for (const tool of [
      "update_file",
      "move_file",
      "trash_file",
      "untrash_file",
      "share_file",
      "update_permission",
      "remove_permission",
    ]) {
      expect(toolOf(gdrive, tool).snapshot).toBeTypeOf("function")
      expect(toolOf(gdrive, tool).recheck).toBeTypeOf("function")
    }
  })

  it("share one Google account between Gmail, Calendar and Drive", () => {
    const drive = driveConnector(google, DRIVE_LIMITS)
    expect(drive.id).toBe("gdrive")
    expect(drive.name).toEqual({ en: "Google Drive" })
    expect(drive.sessions).toEqual({ bot: "working" })
    expect(drive.accounts).toEqual({
      kind: "oauth",
      provider: "google",
      scopes: [...DRIVE_SCOPES],
    })
    expect([...DRIVE_SCOPES]).toEqual(["https://www.googleapis.com/auth/drive"])
  })

  it("declares the file capabilities of the tools that save and change files", () => {
    const drive = driveConnector(google, DRIVE_LIMITS)
    const save = toolOf(drive, "save_file")
    expect(save.requires).toEqual(["files.write"])
    expect(save.readOnly).toBeUndefined()
    const upload = toolOf(drive, "upload_file")
    expect(upload.permission).toEqual({
      default: "ask",
      byTargetKind: { bot: "allow", workspace: "ask" },
    })
    expect(upload.requires).toEqual(["files.read"])
    const update = toolOf(drive, "update_private_file")
    expect(update.requires).toEqual(["files.read"])
    for (const name of [
      "search",
      "list_folder",
      "get_file",
      "read_file",
      "read_spreadsheet",
      "list_drives",
      "list_permissions",
    ]) {
      expect(toolOf(drive, name).readOnly).toBe(true)
    }
  })

  it("gives Gmail no From parameter, because Gmail does not use send-as", () => {
    const gmail = gmailConnector(google, senders)
    for (const name of ["send", "reply", "forward", "create_draft", "update_draft"]) {
      const schema = toolOf(gmail, name).parameters
      expect(schema).toBeDefined()
      expect(Object.keys(schema ?? {})).not.toContain("from")
    }
  })

  it("asks for Gmail (modify and filters) and Calendar (events, the calendar list, free/busy) only", () => {
    expect(gmailConnector(google, senders).accounts).toEqual({
      kind: "oauth",
      provider: "google",
      scopes: [...GMAIL_SCOPES],
    })
    expect(GMAIL_SCOPES).not.toContain("https://mail.google.com/")
    const calendar = calendarConnector(google, createOwnChanges(Date.now, 1))
    expect(calendar.accounts).toEqual({
      kind: "oauth",
      provider: "google",
      scopes: [...CALENDAR_SCOPES],
    })
    expect(CALENDAR_SCOPES).toHaveLength(3)
  })
})
