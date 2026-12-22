import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { parse } from "yaml"
import { createPlugin, titleOf, withRowExports } from "../scripts/new-plugin.mjs"
import {
  DEFAULT_DIRECTORY,
  DEFAULT_PACKAGE,
  rowIdOf,
  rowNameOf,
} from "../scripts/package-kinds.mjs"
import {
  displayResourceProblems,
  displayTextProblems,
  readManifest,
  rowResourceDirectory,
} from "./support/packages"

const repository = fileURLToPath(new URL("..", import.meta.url))

describe("titleOf", () => {
  it("writes a sentence-case title", () => {
    expect(titleOf("gmail")).toBe("Gmail")
    expect(titleOf("google-drive")).toBe("Google drive")
  })
})

describe("rowIdOf and rowNameOf", () => {
  it("derives the row id and the plugin name of a default connector row", () => {
    expect(rowIdOf("gmail")).toBe("connector-gmail")
    expect(rowNameOf("gmail")).toBe(`${DEFAULT_PACKAGE}/gmail`)
  })
})

describe("withRowExports", () => {
  it("puts the row's exports in name order, before ./package.json", () => {
    const exports = {
      "./cordis.patch.yml": "./cordis.patch.yml",
      "./locale/*.json": "./locale/*.json",
      "./icon": "./icon.svg",
      "./b": "./lib/b/index.js",
      "./b/icon": "./rows/b/icon.svg",
      "./package.json": "./package.json",
    }
    expect(Object.keys(withRowExports(exports, "a"))).toEqual([
      "./cordis.patch.yml",
      "./locale/*.json",
      "./icon",
      "./a",
      "./a/icon",
      "./a/locale/*.json",
      "./b",
      "./b/icon",
      "./package.json",
    ])
    expect(Object.keys(withRowExports(exports, "c")).slice(-4)).toEqual([
      "./c",
      "./c/icon",
      "./c/locale/*.json",
      "./package.json",
    ])
  })
})

describe("createPlugin", () => {
  let root: string
  const defaults = () => join(root, "packages", DEFAULT_DIRECTORY)

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "new-plugin-"))
    for (const path of ["package.json", "cordis.patch.yml"]) {
      cpSync(join(repository, "packages", DEFAULT_DIRECTORY, path), join(defaults(), path))
    }
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it("adds a row that follows the repository conventions", async () => {
    const created = await createPlugin(root, "my-thing")

    expect(created).toEqual({
      rowId: "connector-my-thing",
      rowName: "@loutres/dsh-connectors-default/my-thing",
    })
    expect(displayResourceProblems(rowResourceDirectory(root, "my-thing"))).toEqual([])
    const source = readFileSync(join(defaults(), "src", "my-thing", "index.ts"), "utf8")
    expect(source).toContain('export const name = "connector-my-thing"')
  })

  it("leaves placeholder text that the repository test rejects", async () => {
    await createPlugin(root, "my-thing")

    expect(displayTextProblems(rowResourceDirectory(root, "my-thing"))).not.toEqual([])
  })

  it("adds the row to the package's patch, last", async () => {
    const patchPath = join(defaults(), "cordis.patch.yml")
    const before = readFileSync(patchPath, "utf8")
    await createPlugin(root, "my-thing")
    const after = readFileSync(patchPath, "utf8")

    expect(after).toBe(
      `${before}    - id: connector-my-thing\n      name: "@loutres/dsh-connectors-default/my-thing"\n`,
    )
    expect(parse(after)).toEqual([
      {
        insert: [
          ...parse(before)[0].insert,
          { id: "connector-my-thing", name: "@loutres/dsh-connectors-default/my-thing" },
        ],
      },
    ])
    expect(readManifest(defaults()).exports?.["./my-thing"]).toBe("./lib/my-thing/index.js")
  })

  it("refuses a patch without exactly one insert operation", async () => {
    writeFileSync(join(defaults(), "cordis.patch.yml"), "- remove: connector-old\n")

    await expect(createPlugin(root, "my-thing")).rejects.toThrow("0 insert operations")
    expect(existsSync(join(defaults(), "src", "my-thing"))).toBe(false)
  })

  it("refuses a row the patch already inserts", async () => {
    writeFileSync(
      join(defaults(), "cordis.patch.yml"),
      '- insert:\n    - id: connector-my-thing\n      name: "@loutres/dsh-connectors-default/my-thing"\n',
    )
    await expect(createPlugin(root, "my-thing")).rejects.toThrow(
      "already inserts connector-my-thing",
    )
  })

  it("refuses a row whose directory already exists", async () => {
    await createPlugin(root, "my-thing")
    await expect(createPlugin(root, "my-thing")).rejects.toThrow("already exists")
  })

  it("refuses the hub name, whose row the base bundle already inserts", async () => {
    await expect(createPlugin(root, "hub")).rejects.toThrow("already inserts connector-hub")
  })

  it("refuses a name that is not kebab-case", async () => {
    await expect(createPlugin(root, "My_Thing")).rejects.toThrow("kebab-case")
  })
})
