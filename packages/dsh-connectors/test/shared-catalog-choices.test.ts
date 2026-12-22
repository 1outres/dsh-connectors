import { describe, expect, it } from "vitest"
import { type CatalogFacts, catalogChoices } from "../src/shared/catalog-choices"

const icon = { kind: "builtin", name: "connector" } as const
const item = (id: string, requires?: CatalogFacts["items"][number]["requires"]) => ({
  id,
  name: { en: id.toUpperCase() },
  description: { en: `${id} tools` },
  icon,
  ...(requires === undefined ? {} : { requires }),
})

const w1 = { kind: "workspace", id: "w1", title: "notes" }
const w2 = { kind: "workspace", id: "w2", title: "code" }

const facts = (overrides: Partial<CatalogFacts> = {}): CatalogFacts => ({
  items: [item("outline"), item("gmail"), item("desktop", { targetKinds: ["bot"] })],
  entries: [],
  targets: [w1, w2],
  capabilities: ["files.read"],
  ...overrides,
})

describe("the catalog choices of a target page", () => {
  it("lists every connector by name and marks the ones already visible as added", () => {
    const choices = catalogChoices(
      { kind: "target", target: w1 },
      facts({
        entries: [
          { scope: { kind: "global" }, connector: "gmail" },
          { scope: { kind: "target", target: w2 }, connector: "outline" },
        ],
      }),
    )
    expect(choices.map((choice) => [choice.id, choice.state.kind])).toEqual([
      ["desktop", "unmet"],
      ["gmail", "added"],
      ["outline", "available"],
    ])
  })

  it("explains what the target cannot give", () => {
    const choices = catalogChoices(
      { kind: "target", target: w1 },
      facts({ items: [item("files", { capabilities: ["files.read", "files.write"] })] }),
    )
    expect(choices[0]?.state).toEqual({
      kind: "unmet",
      block: { kind: "capabilities", missing: ["files.write"] },
    })
  })

  it("leaves out the target kinds a connector does not support", () => {
    const [desktop] = catalogChoices(
      { kind: "target", target: w1 },
      facts({ items: [item("desktop", { targetKinds: ["bot"] })] }),
    )
    expect(desktop?.state).toEqual({
      kind: "unmet",
      block: { kind: "target-kind", allowed: ["bot"] },
    })
  })
})

describe("the catalog choices of the global page", () => {
  it("names the targets that already hold the connector", () => {
    const choices = catalogChoices(
      { kind: "global", targetKind: "workspace" },
      facts({
        items: [item("outline"), item("gmail")],
        entries: [
          { scope: { kind: "target", target: w2 }, connector: "outline" },
          { scope: { kind: "global" }, connector: "gmail" },
        ],
      }),
    )
    expect(choices.map((choice) => choice.state)).toEqual([
      { kind: "added" },
      { kind: "added-elsewhere", targets: [w2] },
    ])
  })

  it("does not check capabilities, which differ between targets", () => {
    const [files] = catalogChoices(
      { kind: "global", targetKind: "workspace" },
      facts({ items: [item("files", { capabilities: ["process"] })] }),
    )
    expect(files?.state).toEqual({ kind: "available" })
  })
})
