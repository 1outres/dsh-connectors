import { describe, expect, it } from "vitest"
import { type ConnectorTool, defineConnector } from "../src/contract"
import { hubFixture, targetKind, tool } from "./support/hub"

const base = (tools: readonly ConnectorTool[]) =>
  defineConnector({
    id: "wiki",
    name: { en: "Wiki" },
    description: { en: "A wiki." },
    icon: { kind: "builtin", name: "book" },
    tools,
  })

describe("connector definition validation at registration", () => {
  it("refuses invalid tool schemas and reserved account arguments", () => {
    const h = hubFixture()
    expect(() =>
      h.hub.registerConnector(
        base([
          {
            ...tool("search"),
            parameters: {},
            inputSchema: { type: "object" },
          } as never,
        ]),
      ),
    ).toThrow("exactly one of parameters and inputSchema")
    expect(() =>
      h.hub.registerConnector(
        base([
          {
            ...tool("search"),
            inputSchema: undefined,
            parameters: { bad: { type: "not-a-type" } },
          } as never,
        ]),
      ),
    ).toThrow('connector "wiki"')
    expect(() =>
      h.hub.registerConnector(
        base([
          {
            ...tool("search"),
            inputSchema: undefined,
            parameters: { account: { type: "string" } },
          } as never,
        ]),
      ),
    ).toThrow('declares "account"')
    expect(() =>
      h.hub.registerConnector(
        defineConnector({
          id: "wiki",
          name: { en: "Wiki" },
          description: { en: "A wiki." },
          icon: { kind: "builtin", name: "book" },
          accounts: { kind: "oauth", provider: "acme", scopes: ["wiki"] },
          tools: [
            {
              ...tool("search"),
              inputSchema: {
                type: "object",
                properties: { account: { type: "string" } },
              },
            } as never,
          ],
        }),
      ),
    ).toThrow('declares "account"')
  })

  it("refuses bad permissions, timings and capability lists", () => {
    const h = hubFixture()
    expect(() =>
      h.hub.registerConnector(
        base([{ ...tool("search"), permission: { default: "sometimes" } } as never]),
      ),
    ).toThrow("permission")
    expect(() =>
      h.hub.registerConnector(
        base([{ ...tool("search"), ask: { waitMs: 100, ttlMs: 50 } } as never]),
      ),
    ).toThrow("ask.ttlMs")
    expect(() =>
      h.hub.registerConnector(base([{ ...tool("search"), maxResultChars: 0 } as never])),
    ).toThrow("maxResultChars")
    expect(() =>
      h.hub.registerConnector(
        defineConnector({
          id: "wiki",
          name: { en: "Wiki" },
          description: { en: "A wiki." },
          icon: { kind: "builtin", name: "book" },
          tools: [tool("search")],
          requires: { capabilities: ["files.read"] },
        }),
      ),
    ).not.toThrow()
    expect(() =>
      h.hub.registerConnector(base([{ ...tool("search"), requires: [""] } as never])),
    ).toThrow("requires")
  })

  it("validates account rules and session maps", () => {
    const h = hubFixture()
    expect(() =>
      h.hub.registerConnector(
        defineConnector({
          id: "wiki",
          name: { en: "Wiki" },
          description: { en: "A wiki." },
          icon: { kind: "builtin", name: "book" },
          tools: [tool("search")],
          accounts: { kind: "oauth", provider: "acme", scopes: [] } as never,
        }),
      ),
    ).toThrow("scopes")
    expect(() =>
      h.hub.registerConnector(
        defineConnector({
          id: "wiki",
          name: { en: "Wiki" },
          description: { en: "A wiki." },
          icon: { kind: "builtin", name: "book" },
          tools: [tool("search")],
          accounts: { kind: "secret", provider: "acme", scopes: ["x"] } as never,
        }),
      ),
    ).toThrow("no scopes")
    expect(() =>
      h.hub.registerConnector(
        defineConnector({
          id: "wiki",
          name: { en: "Wiki" },
          description: { en: "A wiki." },
          icon: { kind: "builtin", name: "book" },
          tools: [tool("search")],
          sessions: { bot: "" },
        }),
      ),
    ).toThrow("session class")
  })

  it("requires definitions with a name and description text", () => {
    const h = hubFixture()
    expect(() => h.hub.registerConnector({ ...base([tool("search")]), name: { en: "" } })).toThrow(
      "name",
    )
    expect(() =>
      h.hub.registerConnector({ ...base([tool("search")]), description: { en: " " } }),
    ).toThrow("description")
  })

  it("refuses session classes within unknown classes and cycles", () => {
    const unknown = hubFixture()
    expect(() =>
      unknown.hub.registerTargetKind(
        targetKind({
          id: "bot",
          sessionClasses: [{ id: "main", label: { en: "Main" }, within: ["missing"] }],
        }),
      ),
    ).toThrow('unknown session class "missing"')
    const cycle = hubFixture()
    expect(() =>
      cycle.hub.registerTargetKind(
        targetKind({
          id: "bot",
          sessionClasses: [
            { id: "main", label: { en: "Main" }, within: ["working"] },
            { id: "working", label: { en: "Working" }, within: ["main"] },
          ],
        }),
      ),
    ).toThrow("cycle")
    const self = hubFixture()
    expect(() =>
      self.hub.registerTargetKind(
        targetKind({
          id: "bot",
          sessionClasses: [{ id: "main", label: { en: "Main" }, within: ["main"] }],
        }),
      ),
    ).toThrow("cycle")
    const valid = hubFixture()
    expect(() =>
      valid.hub.registerTargetKind(
        targetKind({
          id: "bot",
          sessionClasses: [
            { id: "main", label: { en: "Main" }, within: ["working", "bot"] },
            { id: "working", label: { en: "Working" }, within: ["bot"] },
            { id: "bot", label: { en: "Bot" } },
          ],
        }),
      ),
    ).not.toThrow()
  })
})
