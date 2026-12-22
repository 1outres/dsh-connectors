import { describe, expect, it } from "vitest"
import type { AnyConnectorDefinition } from "../src/contract"
import { connectorToolName, definitionProblem } from "../src/shared/definition"

const tool = {
  name: "search",
  description: "Search things.",
  inputSchema: { type: "object" as const },
  permission: { default: "allow" as const },
  preview: () => ({ title: "Search", fields: [] }),
  execute: async () => ({ text: "ok" }),
}

const definition = {
  id: "wiki",
  name: { en: "Wiki" },
  description: { en: "A wiki." },
  icon: { kind: "builtin", name: "book" },
  tools: [tool],
} as unknown as AnyConnectorDefinition

describe("definitionProblem", () => {
  it("accepts a valid connector definition", () => {
    expect(definitionProblem(definition)).toBeUndefined()
  })

  it("refuses an id that does not match CONNECTOR_ID", () => {
    expect(definitionProblem({ ...definition, id: "Bad-Id" })).toContain("id")
    expect(definitionProblem({ ...definition, id: "a".repeat(33) })).toContain("id")
  })

  it("refuses bad tool names, duplicates and length overflow", () => {
    expect(definitionProblem({ ...definition, tools: [{ ...tool, name: "Bad" }] })).toContain(
      "tool",
    )
    expect(
      definitionProblem({
        ...definition,
        tools: [tool, { ...tool }],
      }),
    ).toContain("twice")
    expect(definitionProblem({ ...definition, tools: [{ ...tool, name: "accounts" }] })).toContain(
      "accounts",
    )
    expect(
      definitionProblem({
        ...definition,
        id: "a".repeat(32),
        tools: [{ ...tool, name: "b".repeat(32) }],
      }),
    ).toContain("64")
  })

  it("refuses invalid setting fields", () => {
    expect(
      definitionProblem({
        ...definition,
        settings: [
          {
            key: "Bad",
            kind: "toggle",
            label: { en: "Bad" },
            agent: { note: "n", change: "free" },
            default: true,
          },
        ],
      }),
    ).toContain("settings")
  })

  it("refuses requiring the connector itself", () => {
    expect(definitionProblem({ ...definition, requires: { connectors: ["wiki"] } })).toContain(
      "itself",
    )
  })
})

describe("connectorToolName", () => {
  it("joins the connector id and tool name", () => {
    expect(connectorToolName("wiki", "search")).toBe("wiki_search")
  })
})
