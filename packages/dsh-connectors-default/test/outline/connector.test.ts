import { describe, expect, it } from "vitest"
import { outlineConnector } from "../../src/outline/host/connector"

const ALLOW = [
  "search",
  "get_document",
  "list_documents",
  "list_drafts",
  "list_collections",
  "get_collection",
  "list_comments",
  "create_draft",
  "update_draft",
]

const BOT_ALLOW = [...ALLOW, "upload_attachment", "get_attachment"]

const ASK = [
  "create_document",
  "update_document",
  "publish_document",
  "move_document",
  "archive_document",
  "restore_document",
  "delete_document",
  "create_comment",
  "update_comment",
  "delete_comment",
]

const connector = outlineConnector({
  maxUploadBytes: 1_000_000,
  maxDownloadBytes: 20 * 1024 * 1024,
})
const toolOf = (name: string) => {
  const found = connector.tools.find((tool) => tool.name === name)
  if (found === undefined) throw new Error(`no tool ${name}`)
  return found
}
const permissionOf = (name: string, subject: "bot" | "workspace") => {
  const permission = toolOf(name).permission
  return permission.byTargetKind?.[subject] ?? permission.default
}

describe("the Outline connector", () => {
  it("has the spec's tools and default permissions, for the Main session, as a credential account", () => {
    const byPermission = (permission: string, subject: "bot" | "workspace" = "bot") =>
      connector.tools
        .filter((tool) => subject === "bot" || !tool.requires?.includes("files.write"))
        .filter((tool) => permissionOf(tool.name, subject) === permission)
        .map((tool) => tool.name)
        .sort()
    expect(byPermission("allow")).toEqual([...BOT_ALLOW].sort())
    expect(byPermission("ask")).toEqual([...ASK].sort())
    expect(byPermission("disallow")).toEqual([])
    expect(byPermission("allow", "workspace")).toEqual([...ALLOW].sort())
    expect(byPermission("ask", "workspace")).toEqual([...ASK, "upload_attachment"].sort())
    expect(permissionOf("upload_attachment", "bot")).toBe("allow")
    expect(permissionOf("upload_attachment", "workspace")).toBe("ask")
    expect(permissionOf("get_attachment", "bot")).toBe("allow")
    expect(connector).toMatchObject({
      id: "outline",
      name: { en: "Outline" },
      sessions: { bot: "main" },
      accounts: { kind: "credential", provider: "outline" },
      icon: { kind: "image", url: expect.stringMatching(/^data:image\/svg\+xml,/) },
    })
    expect(connector.tools).toHaveLength(BOT_ALLOW.length + ASK.length)
  })

  it("reads the target of every Ask tool for its preview and checks it again before acting", () => {
    for (const name of ASK) {
      expect(toolOf(name).snapshot, name).toBeTypeOf("function")
      expect(toolOf(name).recheck, name).toBeTypeOf("function")
    }
    for (const name of ALLOW) {
      expect(toolOf(name).snapshot, name).toBeUndefined()
      expect(toolOf(name).recheck, name).toBeUndefined()
    }
  })

  it("declares the file capabilities of the tools that read and save files", () => {
    expect(toolOf("get_attachment").requires).toEqual(["files.write"])
    expect(toolOf("upload_attachment").requires).toEqual(["files.read"])
  })

  it("tells the model which tool changes a private draft and which one a document others see", () => {
    expect(toolOf("create_draft").description).toContain("private draft")
    expect(toolOf("create_draft").description).toContain("outline_publish_document")
    expect(toolOf("update_draft").description).toContain("outline_update_document")
    expect(toolOf("update_document").description).toContain("outline_update_draft")
    expect(toolOf("create_document").description).toContain("outline_create_draft")
    for (const name of ["create_draft", "update_draft", "create_document", "update_document"]) {
      expect(toolOf(name).description, name).toContain("Outline markdown")
      expect(toolOf(name).description, name).toContain("notif")
    }
    expect(toolOf("create_comment").description).toContain("notif")
    for (const name of ["create_draft", "update_document", "create_comment"]) {
      expect(toolOf(name).description, name).toContain("group mention")
    }
    expect(toolOf("list_drafts").description).toContain("outline_get_document")
    expect(toolOf("upload_attachment").description).toContain("markdown")
    expect(toolOf("upload_attachment").description).toContain(
      "any member of the workspace who has its link can download it",
    )
    expect(toolOf("upload_attachment").description).not.toContain("nobody sees")
  })
})
