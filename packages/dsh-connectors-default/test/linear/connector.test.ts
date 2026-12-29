import { describe, expect, it } from "vitest"
import { linearConnector } from "../../src/linear/host/connector"

const READING = [
  "search_issues",
  "list_issues",
  "get_issue",
  "list_issue_comments",
  "list_sub_issues",
  "list_issue_relations",
  "list_issue_history",
  "list_issue_attachments",
  "list_teams",
  "list_projects",
  "get_project",
  "list_cycles",
  "list_workflow_states",
  "list_labels",
  "list_users",
  "list_documents",
  "get_document",
]

const WRITING = [
  "create_issue",
  "update_issue",
  "create_label",
  "add_comment",
  "create_project",
  "update_project",
  "create_document",
  "update_document",
  "archive_issue",
  "delete_issue",
  "delete_project",
  "delete_document",
]

describe("the Linear connector", () => {
  const connector = linearConnector()

  it("defines all reading and writing tools", () => {
    expect(connector.tools.map((tool) => tool.name).sort()).toEqual([...READING, ...WRITING].sort())
  })

  it("lets reading run freely and asks before every write", () => {
    for (const name of READING) {
      const tool = connector.tools.find((entry) => entry.name === name)
      if (tool === undefined) throw new Error(`no tool ${name}`)
      expect(tool.permission).toEqual({ default: "allow" })
      expect(tool.readOnly).toBe(true)
      expect(tool.exclusive).toBeUndefined()
      expect(tool.maxResultChars).toBeDefined()
      expect(tool.snapshot).toBeUndefined()
      expect(tool.preview).toBeTypeOf("function")
    }
    for (const name of WRITING) {
      const tool = connector.tools.find((entry) => entry.name === name)
      if (tool === undefined) throw new Error(`no tool ${name}`)
      expect(tool.permission).toEqual({ default: "ask" })
      expect(tool.readOnly).toBeUndefined()
      expect(tool.exclusive).toBeUndefined()
      expect(tool.snapshot).toBeTypeOf("function")
      expect(tool.preview).toBeTypeOf("function")
      expect(tool.recheck).toBeTypeOf("function")
    }
  })

  it("declares the notification event source", () => {
    expect(connector.events?.kinds.map((kind) => kind.kind)).toEqual([
      "linear.issue.assigned",
      "linear.issue.unassigned",
      "linear.issue.mentioned",
      "linear.issue.commented",
      "linear.issue.status_changed",
      "linear.issue.reaction",
      "linear.notification.other",
    ])
    expect(connector.events?.urgency).toBe("batched")
    expect(connector.events?.intervalMs).toBe(120_000)
  })
})
