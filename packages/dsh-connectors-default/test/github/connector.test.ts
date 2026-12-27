import { describe, expect, it } from "vitest"
import { githubConnector } from "../../src/github/host/connector"

const READ = [
  "search",
  "get_repository",
  "list_issues",
  "get_issue",
  "list_comments",
  "get_comment",
  "list_pull_requests",
  "get_pull_request",
  "get_pull_request_files",
  "list_pull_request_reviews",
  "list_pull_request_review_comments",
  "list_commits",
  "get_commit",
  "get_contents",
  "list_branches",
  "list_releases",
  "get_release",
  "list_workflow_runs",
  "get_workflow_run",
  "get_job_logs",
  "list_notifications",
]

const DOCUMENT = [
  "get_issue",
  "get_comment",
  "get_pull_request",
  "get_pull_request_files",
  "get_commit",
  "get_contents",
  "get_release",
]

const ASK = [
  "create_issue",
  "update_issue",
  "set_labels",
  "set_assignees",
  "create_comment",
  "update_comment",
  "delete_comment",
  "create_pull_request",
  "update_pull_request",
  "create_review",
  "merge_pull_request",
  "create_branch",
  "write_file",
  "delete_file",
  "create_release",
  "rerun_workflow",
]

const connector = githubConnector({ now: () => 0, digest: (value) => value })
const toolOf = (name: string) => {
  const found = connector.tools.find((tool) => tool.name === name)
  if (found === undefined) throw new Error(`no tool ${name}`)
  return found
}

describe("the GitHub connector", () => {
  it("has the read tools allowed, the write tools on ask, and the notification read tool allowed", () => {
    expect(connector.tools.map((tool) => tool.name).sort()).toEqual(
      [...READ, "mark_notifications_read", ...ASK].sort(),
    )
    expect(connector.tools).toHaveLength(38)
    for (const name of READ) {
      const tool = toolOf(name)
      expect(tool.permission.default, name).toBe("allow")
      expect(tool.readOnly, name).toBe(true)
      expect(tool.snapshot, name).toBeUndefined()
      expect(tool.recheck, name).toBeUndefined()
      expect(tool.requires, name).toBeUndefined()
      expect(tool.description, name).toContain("outside data")
      expect(tool.maxResultChars, name).toBe(DOCUMENT.includes(name) ? 100_000 : 64_000)
    }
    const mark = toolOf("mark_notifications_read")
    expect(mark.permission.default).toBe("allow")
    expect(mark.readOnly).toBeUndefined()
    expect(mark.snapshot).toBeUndefined()
    expect(mark.recheck).toBeUndefined()
    expect(mark.maxResultChars).toBeUndefined()
    for (const name of ASK) {
      const tool = toolOf(name)
      expect(tool.permission.default, name).toBe("ask")
      expect(tool.readOnly, name).toBeUndefined()
      expect(tool.snapshot, name).toBeTypeOf("function")
      expect(tool.recheck, name).toBeTypeOf("function")
      expect(tool.requires, name).toBeUndefined()
      expect(tool.maxResultChars, name).toBeUndefined()
    }
  })

  it("sets exclusive keys only for file writes and merges", () => {
    expect(toolOf("write_file").exclusive).toBe("contents")
    expect(toolOf("delete_file").exclusive).toBe("contents")
    expect(toolOf("merge_pull_request").exclusive).toBe("merge")
    for (const name of [...READ, "mark_notifications_read", ...ASK]) {
      if (name === "write_file" || name === "delete_file" || name === "merge_pull_request") continue
      expect(toolOf(name).exclusive, name).toBeUndefined()
    }
  })

  it("has the metadata of a credential connector for the Main session", () => {
    expect(connector).toMatchObject({
      id: "github",
      name: { en: "GitHub" },
      sessions: { bot: "main" },
      accounts: { kind: "credential", provider: "github" },
      icon: { kind: "image", url: expect.stringMatching(/^data:image\/svg\+xml,/) },
    })
    expect(connector.description.en).toContain("Follow the Markdown style of the text you read")
    expect(connector.description.en).toContain("Write @login mentions only when the user asks.")
    expect(connector.description.ja).toContain("Markdown の書式")
    expect(connector.description.ja).toContain("メンションは、ユーザに頼まれたときだけ")
  })

  it("gives the notification event source its kinds and interval", () => {
    const events = connector.events
    if (events === undefined) throw new Error("the GitHub connector has no event source")
    expect(events.urgency).toBe("batched")
    expect(events.intervalMs).toBe(60_000)
    expect(events.kinds).toHaveLength(17)
    expect(events.kinds.map((kind) => kind.kind)).toContain("github.notification.mention")
    expect(events.kinds.map((kind) => kind.kind)).toContain("github.notification.other")
    for (const kind of events.kinds) {
      expect(kind.label.en, kind.kind).not.toBe("")
      expect(kind.label.ja, kind.kind).not.toBe("")
    }
  })
})
