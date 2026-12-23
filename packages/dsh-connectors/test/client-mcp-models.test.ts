import { describe, expect, it } from "vitest"
import {
  EMPTY_MCP_DRAFT,
  type McpDraft,
  mcpDraftIssue,
  mcpInputOf,
  suggestedMcpId,
} from "../src/client/mcp/draft"
import { initialChoices, loadPlanOf, pinPermissionsOf, toolsStageOf } from "../src/client/mcp/plan"
import type { ConnectionView } from "../src/contract"
import { parseMcpServerInput } from "../src/shared/mcp-server"
import type { McpEntryView } from "../src/shared/mcp-views"

const draft = (over: Partial<McpDraft>): McpDraft => ({
  ...EMPTY_MCP_DRAFT,
  id: "notes",
  name: "Notes",
  url: "https://notes.example/mcp",
  ...over,
})

describe("the MCP form draft", () => {
  it("makes an HTTP input with headers and a bearer header", () => {
    const input = mcpInputOf(
      draft({
        headers: "X-Team: blue\n\n",
        auth: "header",
        sessions: { bot: "main", workspace: "" },
      }),
    )
    expect(input).toEqual({
      id: "notes",
      name: "Notes",
      transport: {
        kind: "http",
        url: "https://notes.example/mcp",
        headers: { "X-Team": "blue" },
      },
      auth: { kind: "header", header: { kind: "bearer" } },
      sessions: { bot: "main" },
    })
    expect(parseMcpServerInput(input).ok).toBe(true)
  })

  it("makes a stdio input with arguments, environment, folder and setup and never an auth", () => {
    const input = mcpInputOf(
      draft({
        transport: "stdio",
        command: " npx ",
        args: "-y\n@acme/server\n",
        env: "TOKEN=abc=def\nMODE = fast",
        cwd: "tools",
        setup: "npm install",
        auth: "oauth",
      }),
    )
    expect(input).toEqual({
      id: "notes",
      name: "Notes",
      transport: {
        kind: "stdio",
        command: "npx",
        args: ["-y", "@acme/server"],
        env: { TOKEN: "abc=def", MODE: "fast" },
        accountEnv: [],
        cwd: "tools",
        setup: "npm install",
      },
      auth: { kind: "none" },
    })
  })

  it("reads account variable names one per line and refuses names in the environment", () => {
    const input = mcpInputOf(
      draft({
        transport: "stdio",
        command: "npx",
        accountEnv: " API_TOKEN \n\nTEAM",
      }),
    )
    expect(input.transport).toMatchObject({ kind: "stdio", accountEnv: ["API_TOKEN", "TEAM"] })
    expect(
      mcpDraftIssue(
        draft({ transport: "stdio", command: "x", accountEnv: "API_TOKEN\nAPI_TOKEN" }),
        [],
      ),
    ).toEqual({ field: "accountEnv", kind: "account-env" })
    expect(
      mcpDraftIssue(
        draft({ transport: "stdio", command: "x", env: "TOKEN=1", accountEnv: "TOKEN" }),
        [],
      ),
    ).toEqual({ field: "accountEnv", kind: "account-env" })
    expect(
      mcpDraftIssue(draft({ transport: "stdio", command: "x", accountEnv: "1BAD" }), []),
    ).toEqual({ field: "accountEnv", kind: "account-env" })
  })

  it("splits OAuth scopes on spaces and lines", () => {
    expect(mcpInputOf(draft({ auth: "oauth", scopes: "read write\nadmin" })).auth).toEqual({
      kind: "oauth",
      scopes: ["read", "write", "admin"],
    })
  })

  it("names the first field to fix", () => {
    expect(mcpDraftIssue(draft({ id: "" }), [])).toEqual({ field: "id", kind: "id-empty" })
    expect(mcpDraftIssue(draft({ id: "Notes!" }), [])).toEqual({ field: "id", kind: "id-format" })
    expect(mcpDraftIssue(draft({}), ["notes"])).toEqual({ field: "id", kind: "id-taken" })
    expect(mcpDraftIssue(draft({ name: " " }), [])).toEqual({ field: "name", kind: "name-empty" })
    expect(mcpDraftIssue(draft({ url: "ftp://x" }), [])).toEqual({ field: "url", kind: "url" })
    expect(mcpDraftIssue(draft({ headers: "no colon" }), [])).toEqual({
      field: "headers",
      kind: "headers",
    })
    expect(
      mcpDraftIssue(draft({ auth: "header", header: "header", headerName: "bad name" }), []),
    ).toEqual({ field: "headerName", kind: "header-name" })
    expect(mcpDraftIssue(draft({ transport: "stdio" }), [])).toEqual({
      field: "command",
      kind: "command-empty",
    })
    expect(mcpDraftIssue(draft({ transport: "stdio", command: "x", env: "1A=b" }), [])).toEqual({
      field: "env",
      kind: "env",
    })
    expect(mcpDraftIssue(draft({ auth: "header", headers: "Authorization: x" }), [])).toEqual({
      kind: "invalid",
    })
    expect(mcpDraftIssue(draft({}), [])).toBeUndefined()
  })

  it("suggests an id from the name", () => {
    expect(suggestedMcpId("My Notes")).toBe("my_notes")
    expect(suggestedMcpId("42 tools")).toBe("mcp_42_tools")
    expect(suggestedMcpId("")).toBe("")
    expect(suggestedMcpId("a".repeat(40))).toHaveLength(24)
  })
})

const view = (over: Partial<McpEntryView> = {}): McpEntryView => ({
  entryId: "e1",
  serverId: "notes",
  name: "Notes",
  transport: "http",
  auth: "none",
  load: "server",
  phase: "draft",
  ...over,
})

const connection = (
  id: string,
  over: Partial<Pick<ConnectionView, "provider" | "status">> = {},
): ConnectionView => ({
  id,
  provider: "mcp-notes",
  method: "secret",
  services: ["notes"],
  label: `Key ${id}`,
  account: { subject: id },
  status: "active",
  createdAt: 1,
  authorizedAt: 1,
  ...over,
})

const targets = [
  { kind: "workspace", id: "w1", title: "notes" },
  { kind: "workspace", id: "w2", title: "code" },
  { kind: "bot", id: "b1", title: "Ada" },
]

const globalSubject = { kind: "global" as const, targetKind: "workspace" }

describe("where the MCP section loads tools from", () => {
  it("needs nothing for a server without sign-in", () => {
    expect(
      loadPlanOf(
        view(),
        { subject: globalSubject, targets, connections: [], selected: [] },
        undefined,
      ),
    ).toEqual({ place: "server", request: {} })
  })

  it("uses an active account of the server's provider, the selected one first", () => {
    const options = {
      subject: globalSubject,
      targets,
      connections: [
        connection("c1"),
        connection("c2"),
        connection("c3", { status: "revoked" }),
        connection("c4", { provider: "google" }),
      ],
      selected: ["c2"],
    }
    const accountView = view({ load: "account", auth: "header", provider: "mcp-notes" })
    expect(loadPlanOf(accountView, options, undefined)).toMatchObject({
      place: "account",
      choices: [
        { value: "c1", label: "Key c1" },
        { value: "c2", label: "Key c2" },
      ],
      chosen: "c2",
      request: { connectionId: "c2" },
    })
    expect(loadPlanOf(accountView, options, "c1").request).toEqual({ connectionId: "c1" })
    expect(loadPlanOf(accountView, { ...options, connections: [] }, undefined)).toMatchObject({
      choices: [],
      chosen: undefined,
      request: undefined,
    })
  })

  it("runs a program in the page's target, or in a chosen target of the page's kind", () => {
    const stdioView = view({ transport: "stdio", load: "target" })
    const onGlobal = loadPlanOf(
      stdioView,
      { subject: globalSubject, targets, connections: [], selected: [] },
      undefined,
    )
    expect(onGlobal).toMatchObject({
      place: "target",
      choices: [
        { value: '["workspace","w1"]', label: "notes" },
        { value: '["workspace","w2"]', label: "code" },
      ],
      request: { target: { kind: "workspace", id: "w1" } },
    })
    const onTarget = loadPlanOf(
      stdioView,
      {
        subject: { kind: "target", target: { kind: "workspace", id: "w2" } },
        targets,
        connections: [],
        selected: [],
      },
      undefined,
    )
    expect(onTarget.request).toEqual({ target: { kind: "workspace", id: "w2" } })
  })

  it("also chooses an account of a local program that reads account variables", () => {
    const stdioView = view({
      transport: "stdio",
      load: "target",
      provider: "mcp-files",
    })
    const plan = loadPlanOf(
      stdioView,
      {
        subject: { kind: "target", target: { kind: "workspace", id: "w1" } },
        targets,
        connections: [
          connection("c1", { provider: "mcp-files" }),
          connection("c2", { provider: "mcp-files" }),
        ],
        selected: ["c2"],
      },
      undefined,
    )
    expect(plan).toMatchObject({
      place: "target",
      chosenAccount: "c2",
      request: { target: { kind: "workspace", id: "w1" }, connectionId: "c2" },
    })
    expect(
      loadPlanOf(
        stdioView,
        {
          subject: { kind: "target", target: { kind: "workspace", id: "w1" } },
          targets,
          connections: [],
          selected: [],
        },
        undefined,
      ),
    ).toMatchObject({ place: "target", request: undefined, missing: "account" })
  })
})

describe("the MCP tools stage", () => {
  it("follows the phase and whether tools were loaded", () => {
    expect(toolsStageOf(view())).toBe("load")
    expect(toolsStageOf(view({ tools: [] }))).toBe("review")
    expect(toolsStageOf(view({ phase: "active", tools: [] }))).toBe("active")
    expect(toolsStageOf(view({ phase: "changed", tools: [] }))).toBe("changed")
  })

  it("keeps a chosen permission per usable tool", () => {
    const tools = [
      {
        mcpName: "Read",
        name: "read",
        description: "",
        readOnly: true,
        permission: "allow" as const,
      },
      { mcpName: "Bad", description: "", readOnly: false, unusable: "no schema" },
    ]
    expect(initialChoices(tools)).toEqual({ Read: "allow" })
    expect(pinPermissionsOf(tools, { Read: "disallow" })).toEqual({ Read: "disallow" })
    expect(pinPermissionsOf(tools, {})).toEqual({ Read: "allow" })
  })
})
