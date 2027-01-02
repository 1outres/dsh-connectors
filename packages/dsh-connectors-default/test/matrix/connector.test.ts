import { describe, expect, it } from "vitest"
import { matrixConnector } from "../../src/matrix/host/connector"

const ALLOW = [
  "list_rooms",
  "read_room",
  "list_threads",
  "read_thread",
  "read_relations",
  "search",
  "list_members",
  "get_profile",
  "download_media",
]

const ASK = [
  "send_message",
  "edit_message",
  "redact_message",
  "react",
  "send_media",
  "join_room",
  "leave_room",
  "create_room",
  "create_dm",
]

const READ_ONLY = ALLOW.filter((name) => name !== "download_media")

const SENDERS = ["send_message", "edit_message", "redact_message", "react", "send_media"]

const SNAPSHOT = [
  "send_message",
  "edit_message",
  "redact_message",
  "react",
  "send_media",
  "join_room",
  "leave_room",
  "create_room",
  "create_dm",
]

const RECHECK = [
  "send_message",
  "edit_message",
  "redact_message",
  "react",
  "send_media",
  "leave_room",
]

const connector = matrixConnector({
  maxUploadBytes: 10 * 1024 * 1024,
  maxDownloadBytes: 20 * 1024 * 1024,
  now: () => 1_700_000_000_000,
  newId: () => "txn",
})

const toolOf = (name: string) => {
  const found = connector.tools.find((tool) => tool.name === name)
  if (found === undefined) throw new Error(`no tool ${name}`)
  return found
}

const permissionOf = (name: string) => toolOf(name).permission.default

describe("the Matrix connector", () => {
  it("has the spec's tools and default permissions, for the Main session, as a credential account", () => {
    const byPermission = (permission: string) =>
      connector.tools
        .filter((tool) => permissionOf(tool.name) === permission)
        .map((tool) => tool.name)
        .sort()
    expect(byPermission("allow")).toEqual([...ALLOW].sort())
    expect(byPermission("ask")).toEqual([...ASK].sort())
    expect(byPermission("disallow")).toEqual([])
    expect(connector).toMatchObject({
      id: "matrix",
      name: { en: "Matrix" },
      sessions: { bot: "main" },
      accounts: { kind: "credential", provider: "matrix" },
      icon: { kind: "image", url: expect.stringMatching(/^data:image\/svg\+xml,/) },
    })
    expect(connector.tools).toHaveLength(ALLOW.length + ASK.length)
    expect(connector.events).toMatchObject({
      urgency: "batched",
      intervalMs: 30_000,
      kinds: [
        {
          kind: "matrix.message.mention",
          label: { en: "Mentioned in a room", ja: "ルームでメンションされた" },
        },
        {
          kind: "matrix.message.direct",
          label: { en: "Direct message", ja: "ダイレクトメッセージ" },
        },
        {
          kind: "matrix.message.thread_reply",
          label: { en: "Thread reply", ja: "スレッドの返信" },
        },
        {
          kind: "matrix.message.room",
          label: { en: "Other message in a room", ja: "ルームのそのほかの発言" },
        },
        { kind: "matrix.room.invite", label: { en: "Invited to a room", ja: "ルームへの招待" } },
      ],
    })
  })

  it("marks only the reading tools as readOnly and shares the send lock between the senders", () => {
    for (const name of READ_ONLY) expect(toolOf(name).readOnly, name).toBe(true)
    for (const name of [...ASK, "download_media"]) {
      expect(toolOf(name).readOnly, name).not.toBe(true)
    }
    for (const name of SENDERS) expect(toolOf(name).exclusive, name).toBe("send")
    for (const name of [...ALLOW, ...ASK].filter((name) => !SENDERS.includes(name))) {
      expect(toolOf(name).exclusive, name).toBeUndefined()
    }
  })

  it("checks the target of each write before approval and again before acting", () => {
    for (const name of SNAPSHOT) expect(toolOf(name).snapshot, name).toBeTypeOf("function")
    for (const name of RECHECK) expect(toolOf(name).recheck, name).toBeTypeOf("function")
    for (const name of ASK.filter((name) => !SNAPSHOT.includes(name))) {
      expect(toolOf(name).snapshot, name).toBeUndefined()
    }
    for (const name of ASK.filter((name) => !RECHECK.includes(name))) {
      expect(toolOf(name).recheck, name).toBeUndefined()
    }
    for (const name of ALLOW) {
      expect(toolOf(name).snapshot, name).toBeUndefined()
      expect(toolOf(name).recheck, name).toBeUndefined()
    }
  })

  it("declares the file capabilities of the tools that read and save files", () => {
    expect(toolOf("download_media").requires).toEqual(["files.write"])
    expect(toolOf("send_media").requires).toEqual(["files.read"])
    expect(toolOf("list_rooms").requires).toBeUndefined()
  })

  it("tells the model which text is outside data and that encrypted rooms are not read", () => {
    for (const name of ALLOW) {
      expect(toolOf(name).description, name).toContain("outside data")
    }
    expect(toolOf("list_rooms").description).toContain("encryption")
    expect(toolOf("read_room").description).toContain("Encrypted rooms cannot be read")
    expect(toolOf("send_media").description).toContain("asks before sending")
    expect(connector.description.en).toContain("End-to-end encrypted rooms")
    expect(connector.description.ja).toContain("エンドツーエンド暗号化")
  })
})
