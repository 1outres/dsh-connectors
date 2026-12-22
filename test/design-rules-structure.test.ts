import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"
import {
  BASE_DIRECTORY,
  BASE_PACKAGE,
  BASE_ROW_ID,
  DEFAULT_DIRECTORY,
  DEFAULT_PACKAGE,
  DEFAULT_ROW_ID,
  rowIdOf,
  rowNameOf,
} from "../scripts/package-kinds.mjs"
import { defaultRowNames, readManifest } from "./support/packages"

const root = fileURLToPath(new URL("..", import.meta.url))
const baseDirectory = join(root, "packages", BASE_DIRECTORY)
const defaultDirectory = join(root, "packages", DEFAULT_DIRECTORY)

function insertedRows(directory: string): unknown {
  return parse(readFileSync(join(directory, "cordis.patch.yml"), "utf8"))
}

describe("the default bundle", () => {
  it("inserts the connector-hub row first, then its own root row, then its connector and provider rows", () => {
    expect(insertedRows(baseDirectory)).toEqual([
      { insert: [{ id: BASE_ROW_ID, name: BASE_PACKAGE }] },
    ])
    const patch = insertedRows(defaultDirectory) as [{ insert: { id: string; name: string }[] }]
    expect(patch).toHaveLength(1)
    const [insert] = patch
    expect(insert.insert[0]).toEqual({ id: BASE_ROW_ID, name: BASE_PACKAGE })
    expect(insert.insert[1]).toEqual({ id: DEFAULT_ROW_ID, name: DEFAULT_PACKAGE })
    const expected = defaultRowNames(root)
      .map((name) => ({ id: rowIdOf(name), name: rowNameOf(name) }))
      .sort((a, b) => a.id.localeCompare(b.id))
    expect([...insert.insert.slice(2)].sort((a, b) => a.id.localeCompare(b.id))).toEqual(expected)
  })

  it("depends on the base package in dependencies, not peerDependencies", () => {
    const manifest = readManifest(defaultDirectory)
    expect(manifest.dependencies?.[BASE_PACKAGE]).toBe("workspace:*")
    expect(manifest.peerDependencies?.[BASE_PACKAGE]).toBeUndefined()
  })

  it("ships its own connector and provider rows", () => {
    expect(defaultRowNames(root)).toContain("gmail")
    expect(readManifest(defaultDirectory).name).toBe(DEFAULT_PACKAGE)
  })
})
