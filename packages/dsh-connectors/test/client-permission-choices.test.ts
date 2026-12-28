import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { FaceContext } from "../src/client/face"
import {
  accountChoiceKey,
  initialPermissionChoices,
  type PermissionChoicesState,
  type PermissionServerValues,
  permissionChoicesReducer,
  permissionServerValues,
  shownAccountPermission,
  shownPermission,
  toolChoiceKey,
} from "../src/client/models/permission-choices"
import { permissionRows, type ToolPermissionRows } from "../src/client/models/tools"
import { ToolsGroupView } from "../src/client/pages/ToolsGroup"
import type { ConnectionView, Permission } from "../src/contract"
import { fakeFace, gmail } from "./support/client"

const server = (
  stored: Readonly<Record<string, Permission | undefined>> = {},
  shown: Readonly<Record<string, Permission>> = {},
): PermissionServerValues => ({ stored, shown })

const choose = (
  state: PermissionChoicesState,
  key: string,
  permission: Permission,
  click: number,
): PermissionChoicesState =>
  permissionChoicesReducer(state, { kind: "choose", key, permission, click })

const answer = (
  state: PermissionChoicesState,
  key: string,
  click: number,
  ok: boolean,
  page: number,
  values: PermissionServerValues = server(),
): PermissionChoicesState =>
  permissionChoicesReducer(state, { kind: "answer", key, click, ok, page, values })

const arrived = (
  state: PermissionChoicesState,
  page: number,
  values: PermissionServerValues,
): PermissionChoicesState => permissionChoicesReducer(state, { kind: "page", page, values })

const reset = (state: PermissionChoicesState, key: string): PermissionChoicesState =>
  permissionChoicesReducer(state, { kind: "reset", key })

const connection = (id: string, label: string): ConnectionView => ({
  id,
  provider: "google",
  method: "oauth",
  services: ["gmail"],
  label,
  account: { subject: id, email: `${label.toLowerCase()}@example.com` },
  status: "active",
  createdAt: 1,
  authorizedAt: 1,
  grantedScopes: [],
})

describe("the permission choices", () => {
  it("shows a choice at once and keeps tools and accounts apart", () => {
    const search = toolChoiceKey("search")
    const account = accountChoiceKey("search", "conn-1")
    expect(
      shownPermission(choose(initialPermissionChoices, search, "ask", 1), search, "allow"),
    ).toBe("ask")
    const state = choose(initialPermissionChoices, account, "disallow", 1)
    expect(shownPermission(state, account, "allow")).toBe("disallow")
    expect(shownPermission(state, search, "allow")).toBe("allow")
  })

  it("keeps a successful choice through pages that came before the answer", () => {
    const key = toolChoiceKey("search")
    const old = server({}, { [key]: "allow" })
    let state = choose(initialPermissionChoices, key, "ask", 1)
    state = arrived(state, 1, old)
    expect(shownPermission(state, key, "allow")).toBe("ask")
    state = answer(state, key, 1, true, 1, old)
    expect(shownPermission(state, key, "allow")).toBe("ask")
    state = arrived(state, 2, old)
    expect(shownPermission(state, key, "allow")).toBe("allow")
  })

  it("drops a successful choice when the server already shows it", () => {
    const key = toolChoiceKey("search")
    let state = choose(initialPermissionChoices, key, "ask", 1)
    state = arrived(state, 1, server({}, { [key]: "ask" }))
    expect(shownPermission(state, key, "allow")).toBe("ask")
    state = answer(state, key, 1, true, 1, server({}, { [key]: "ask" }))
    expect(shownPermission(state, key, "allow")).toBe("allow")
  })

  it("drops a successful choice when the stored layer already has it", () => {
    const key = toolChoiceKey("search")
    let state = choose(initialPermissionChoices, key, "ask", 1)
    state = answer(state, key, 1, true, 0, server({ [key]: "ask" }, { [key]: "allow" }))
    expect(shownPermission(state, key, "allow")).toBe("allow")
  })

  it("drops a failed choice at once", () => {
    const key = toolChoiceKey("search")
    let state = choose(initialPermissionChoices, key, "ask", 1)
    state = answer(state, key, 1, false, 0, server({}, { [key]: "allow" }))
    expect(shownPermission(state, key, "allow")).toBe("allow")
    expect(state.choices).toEqual({})
  })

  it("lets the last click win and ignores the answer of an older click", () => {
    const key = toolChoiceKey("search")
    let state = choose(initialPermissionChoices, key, "ask", 1)
    state = choose(state, key, "allow", 2)
    state = answer(state, key, 1, true, 0, server({}, { [key]: "ask" }))
    expect(shownPermission(state, key, "disallow")).toBe("allow")
    state = answer(state, key, 1, false, 0, server({}, {}))
    expect(shownPermission(state, key, "disallow")).toBe("allow")
    state = answer(state, key, 2, true, 0, server({}, { [key]: "ask" }))
    state = arrived(state, 1, server({}, { [key]: "ask" }))
    expect(shownPermission(state, key, "ask")).toBe("ask")
  })

  it("drops a newer choice when its own click fails", () => {
    const key = toolChoiceKey("search")
    let state = choose(initialPermissionChoices, key, "ask", 1)
    state = choose(state, key, "allow", 2)
    state = answer(state, key, 1, true, 0, server({}, {}))
    state = answer(state, key, 2, false, 0, server({}, {}))
    expect(shownPermission(state, key, "disallow")).toBe("disallow")
  })

  it("keeps quick clicks on different tools independent", () => {
    const search = toolChoiceKey("search")
    const edit = toolChoiceKey("edit")
    let state = choose(initialPermissionChoices, search, "ask", 1)
    state = choose(state, edit, "allow", 2)
    state = answer(state, search, 1, true, 0, server({}, {}))
    state = answer(state, edit, 2, false, 0, server({}, {}))
    expect(shownPermission(state, search, "allow")).toBe("ask")
    expect(shownPermission(state, edit, "disallow")).toBe("disallow")
  })

  it("ends on the server value when the server ends on another value", () => {
    const key = toolChoiceKey("search")
    let state = choose(initialPermissionChoices, key, "ask", 1)
    state = answer(state, key, 1, true, 0, server({}, { [key]: "allow" }))
    expect(shownPermission(state, key, "allow")).toBe("ask")
    state = arrived(state, 1, server({}, { [key]: "disallow" }))
    expect(shownPermission(state, key, "disallow")).toBe("disallow")
  })

  it("makes an account follow its tool unless it has an exception or its own choice", () => {
    const tool = choose(initialPermissionChoices, toolChoiceKey("search"), "allow", 1)
    expect(shownAccountPermission(tool, "search", "conn-1", undefined, "ask")).toBe("allow")
    expect(shownAccountPermission(tool, "search", "conn-1", "disallow", "ask")).toBe("disallow")
    const account = choose(initialPermissionChoices, accountChoiceKey("search", "conn-1"), "ask", 1)
    expect(shownAccountPermission(account, "search", "conn-1", "allow", "allow")).toBe("ask")
    const both = choose(tool, accountChoiceKey("search", "conn-1"), "disallow", 2)
    expect(shownAccountPermission(both, "search", "conn-1", undefined, "ask")).toBe("disallow")
  })

  it("drops a pending choice on reset without touching other keys", () => {
    const search = toolChoiceKey("search")
    const edit = toolChoiceKey("edit")
    const account = accountChoiceKey("search", "conn-1")
    let state = choose(initialPermissionChoices, search, "allow", 1)
    state = choose(state, edit, "ask", 2)
    state = choose(state, account, "disallow", 3)
    state = reset(state, search)
    expect(shownPermission(state, search, "ask")).toBe("ask")
    expect(shownPermission(state, edit, "disallow")).toBe("ask")
    expect(shownPermission(state, account, "allow")).toBe("disallow")
    state = reset(state, account)
    expect(shownPermission(state, account, "allow")).toBe("allow")
  })

  it("reads the stored layer that a permission edit writes", () => {
    const subject = { kind: "target" as const, target: { kind: "workspace", id: "w1" } }
    const entry = gmail({
      base: { accounts: ["conn-1"], settings: {}, permissions: {} },
      override: {
        permissions: { send: { permission: "allow", accounts: { "conn-1": "disallow" } } },
      },
      values: { accounts: ["conn-1"], settings: {}, permissions: { send: "allow" } },
    })
    const tools = permissionRows(subject, entry, [connection("conn-1", "Work")])
    expect(permissionServerValues(entry, tools)).toEqual({
      stored: {
        [toolChoiceKey("send")]: "allow",
        [accountChoiceKey("send", "conn-1")]: "disallow",
      },
      shown: {
        [toolChoiceKey("send")]: "allow",
        [accountChoiceKey("send", "conn-1")]: "disallow",
      },
    })
    const base = gmail({
      base: { accounts: [], settings: {}, permissions: { send: "ask" } },
      values: { accounts: [], settings: {}, permissions: { send: "ask" } },
    })
    const globalTools = permissionRows({ kind: "global", targetKind: "workspace" }, base, [])
    expect(permissionServerValues(base, globalTools).stored[toolChoiceKey("send")]).toBe("ask")
  })
})

describe("the tool permission view", () => {
  it("shows pending choices and lets accounts follow their tool", () => {
    const tool = {
      name: "send",
      toolName: "gmail_send",
      description: "Send a mail.",
      permission: "ask" as const,
      readOnly: false,
    }
    const tools: readonly ToolPermissionRows[] = [
      {
        row: { tool, effective: "ask", stored: undefined, changed: false },
        accounts: [
          { connectionId: "conn-1", name: "Work", effective: "ask", changed: false },
          { connectionId: "conn-2", name: "Home", effective: "disallow", changed: true },
          { connectionId: "conn-3", name: "Other", effective: "ask", changed: false },
        ],
      },
    ]
    let state = choose(initialPermissionChoices, toolChoiceKey("send"), "allow", 1)
    state = choose(state, accountChoiceKey("send", "conn-1"), "disallow", 2)
    const html = renderToStaticMarkup(
      createElement(
        FaceContext.Provider,
        { value: fakeFace().face },
        createElement(ToolsGroupView, {
          error: null,
          tools,
          state,
          edit: async () => true,
          choose: async () => {},
          reset: () => {},
        }),
      ),
    )
    const tagOf = (mark: string): string =>
      html.match(new RegExp(`<div[^>]*${mark}[^>]*>`))?.[0] ?? ""
    expect(tagOf('data-dshc-tool="gmail_send"')).toContain('data-effective="allow"')
    expect(tagOf('data-dshc-tool-account="gmail_send:conn-1"')).toContain(
      'data-effective="disallow"',
    )
    expect(tagOf('data-dshc-tool-account="gmail_send:conn-2"')).toContain(
      'data-effective="disallow"',
    )
    expect(tagOf('data-dshc-tool-account="gmail_send:conn-3"')).toContain('data-effective="allow"')
  })
})
