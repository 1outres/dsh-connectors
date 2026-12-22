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
} from "../scripts/package-kinds.mjs"
import { readManifest } from "./support/packages"

const root = fileURLToPath(new URL("..", import.meta.url))
const baseDirectory = join(root, "packages", BASE_DIRECTORY)
const defaultDirectory = join(root, "packages", DEFAULT_DIRECTORY)

function insertedRows(directory: string): unknown {
  return parse(readFileSync(join(directory, "cordis.patch.yml"), "utf8"))
}

describe("the default bundle", () => {
  it("inserts the same connector-hub row as the base bundle", () => {
    expect(insertedRows(defaultDirectory)).toEqual(insertedRows(baseDirectory))
    expect(insertedRows(baseDirectory)).toEqual([
      { insert: [{ id: BASE_ROW_ID, name: BASE_PACKAGE }] },
    ])
  })

  it("depends on the base package in dependencies, not peerDependencies", () => {
    const manifest = readManifest(defaultDirectory)
    expect(manifest.dependencies?.[BASE_PACKAGE]).toBe("workspace:*")
    expect(manifest.peerDependencies?.[BASE_PACKAGE]).toBeUndefined()
  })

  it("ships no row of its own yet, while its patch has only the base row", () => {
    expect(insertedRows(defaultDirectory)).toEqual([
      { insert: [{ id: BASE_ROW_ID, name: BASE_PACKAGE }] },
    ])
    expect(readManifest(defaultDirectory).name).toBe(DEFAULT_PACKAGE)
  })
})
