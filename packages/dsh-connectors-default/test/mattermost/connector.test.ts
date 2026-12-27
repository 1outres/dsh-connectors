import { describe, expect, it } from "vitest"
import { mattermostConnector } from "../../src/mattermost/host/connector"
import {
  MATTERMOST_DM,
  MATTERMOST_MENTION,
  MATTERMOST_THREAD_REPLY,
} from "../../src/mattermost/host/events"
import { UNTRUSTED } from "../../src/mattermost/host/tools/kit"

type Connector = ReturnType<typeof mattermostConnector>

function toolOf(connector: Connector, name: string) {
  const tool = connector.tools.find((item) => item.name === name)
  if (tool === undefined) throw new Error(`no tool `)
  return tool
}

function parametersOf(tool: Connector["tools"][number]) {
  if (tool.parameters === undefined) throw new Error(`no parameters for `)
  return tool.parameters
}

const readTools = [
  "mattermost_list_teams",
  "mattermost_list_channels",
  "mattermost_search_channels",
  "mattermost_read_channel",
  "mattermost_read_thread",
  "mattermost_search_messages",
  "mattermost_search_users",
]

const writeTools = [
  "mattermost_post_message",
  "mattermost_edit_post",
  "mattermost_delete_post",
  "mattermost_add_reaction",
  "mattermost_join_channel",
  "mattermost_leave_channel",
  "mattermost_create_direct_channel",
  "mattermost_create_group_channel",
]

describe("the Mattermost connector definition", () => {
  it("declares its account, session, events and all seventeen tools", () => {
    const connector = mattermostConnector({ maxUploadBytes: 1_234, maxDownloadBytes: 5_678 })
    expect(connector.id).toBe("mattermost")
    expect(connector.name).toEqual({ en: "Mattermost" })
    expect(connector.description.en).toContain("Mattermost")
    expect(connector.description.ja).toContain("Mattermost")
    expect(connector.accounts).toEqual({ kind: "credential", provider: "mattermost" })
    expect(connector.sessions).toEqual({ bot: "main" })
    expect(connector.events?.urgency).toBe("immediate")
    expect(connector.events?.intervalMs).toBe(60_000)
    expect(connector.events?.kinds.map((kind) => kind.kind)).toEqual([
      MATTERMOST_MENTION,
      MATTERMOST_DM,
      MATTERMOST_THREAD_REPLY,
    ])
    expect(connector.settings).toBeUndefined()
    expect(connector.tools.map((tool) => tool.name).sort()).toEqual(
      [...readTools, ...writeTools, "mattermost_upload_file", "mattermost_get_file"].sort(),
    )
  })

  it("gives the read tools readOnly, no exclusive and a 64 or 100 thousand character cap", () => {
    const connector = mattermostConnector({ maxUploadBytes: 1, maxDownloadBytes: 1 })
    for (const name of readTools) {
      const tool = toolOf(connector, name)
      expect(tool.permission).toEqual({ default: "allow" })
      expect(tool.readOnly).toBe(true)
      expect(tool.exclusive).toBeUndefined()
      expect(tool.snapshot).toBeUndefined()
      expect(tool.recheck).toBeUndefined()
      expect(tool.description).toContain(UNTRUSTED)
      expect(tool.maxResultChars).toBe(
        name === "mattermost_read_channel" || name === "mattermost_read_thread" ? 100_000 : 64_000,
      )
      expect(tool.parameters).toBeDefined()
    }
  })

  it("asks before every write and uses the post or channel exclusive group", () => {
    const connector = mattermostConnector({ maxUploadBytes: 1, maxDownloadBytes: 1 })
    for (const name of writeTools) {
      const tool = toolOf(connector, name)
      expect(tool.permission).toEqual({ default: "ask" })
      expect(tool.readOnly).toBeUndefined()
      expect(tool.snapshot).toBeDefined()
      expect(tool.recheck).toBeDefined()
      expect(tool.exclusive).toBe(
        name.startsWith("mattermost_post") ||
          name === "mattermost_edit_post" ||
          name === "mattermost_delete_post" ||
          name === "mattermost_add_reaction"
          ? "post"
          : "channel",
      )
    }
  })

  it("allows the bot to upload, asks the workspace, and downloads after checking the file", () => {
    const connector = mattermostConnector({ maxUploadBytes: 1_234, maxDownloadBytes: 5_678 })
    const upload = toolOf(connector, "mattermost_upload_file")
    expect(upload.permission).toEqual({
      default: "ask",
      byTargetKind: { bot: "allow", workspace: "ask" },
    })
    expect(upload.requires).toEqual(["files.read"])
    expect(upload.description).toContain("1234")
    expect(upload.snapshot).toBeUndefined()
    expect(upload.recheck).toBeUndefined()
    expect(upload.exclusive).toBeUndefined()
    expect(Object.keys(parametersOf(upload))).toEqual(["channel_id", "path", "name"])
    const download = toolOf(connector, "mattermost_get_file")
    expect(download.permission).toEqual({ default: "allow" })
    expect(download.requires).toEqual(["files.write"])
    expect(download.description).toContain("5678")
    expect(download.snapshot).toBeUndefined()
    expect(download.recheck).toBeUndefined()
    expect(download.exclusive).toBeUndefined()
    expect(download.readOnly).toBeUndefined()
  })

  it("keeps the post, thread and channel argument names in the API form", () => {
    const connector = mattermostConnector({ maxUploadBytes: 1, maxDownloadBytes: 1 })
    const post = toolOf(connector, "mattermost_post_message")
    expect(Object.keys(parametersOf(post))).toEqual([
      "channel_id",
      "message",
      "root_id",
      "file_ids",
    ])
    expect(parametersOf(post).message).toMatchObject({ type: "string", required: true })
    expect(parametersOf(post).file_ids).toMatchObject({ type: "array", items: { type: "string" } })
    expect(parametersOf(post).content_type).toBeUndefined()
    const thread = toolOf(connector, "mattermost_read_thread")
    expect(Object.keys(parametersOf(thread))).toEqual([
      "post_id",
      "limit",
      "from_post",
      "from_create_at",
    ])
    const group = toolOf(connector, "mattermost_create_group_channel")
    expect(parametersOf(group).user_ids).toMatchObject({ type: "array", required: true })
  })
})
