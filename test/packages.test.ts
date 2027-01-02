import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import semver from "semver"
import { describe, expect, it } from "vitest"
import {
  BASE_DIRECTORY,
  BASE_PACKAGE,
  BASE_ROW_ID,
  DEFAULT_DIRECTORY,
  DEFAULT_PACKAGE,
  DEFAULT_ROW_ID,
  PACKAGE_DIRECTORIES,
  SCOPE,
} from "../scripts/package-kinds.mjs"
import {
  colorDistance,
  commonManifestProblems,
  descriptionProblems,
  displayResourceProblems,
  displayTextProblems,
  expectedExports,
  patchRows,
  readManifest,
  tileColorOf,
} from "./support/packages"

const root = fileURLToPath(new URL("..", import.meta.url))
const baseDirectory = join(root, "packages", BASE_DIRECTORY)
const defaultDirectory = join(root, "packages", DEFAULT_DIRECTORY)
const base = readManifest(baseDirectory)
const defaults = readManifest(defaultDirectory)
const MIN_TILE_DISTANCE = 48
const DSH_VERSION = "0.4.0-rc.1"

describe("the packages", () => {
  it("are dsh-connectors and dsh-connectors-default only", () => {
    expect(readdirSync(join(root, "packages")).sort()).toEqual([...PACKAGE_DIRECTORIES].sort())
  })
})

describe.each([
  [BASE_DIRECTORY, baseDirectory, base],
  [DEFAULT_DIRECTORY, defaultDirectory, defaults],
])("%s", (directoryName, directory, manifest) => {
  it("shares the repository manifest conventions and version", () => {
    expect(
      commonManifestProblems(
        directory,
        directoryName,
        base,
        directoryName === DEFAULT_DIRECTORY ? "MIT AND GPL-3.0-or-later" : "MIT",
      ),
    ).toEqual([])
    expect(manifest.version).toBe("0.5.0")
  })

  it("exports exactly what its source tree builds", () => {
    expect(manifest.exports).toEqual(expectedExports(root, directoryName))
  })

  it("ships an en and ja title, description and icon", () => {
    expect(displayResourceProblems(directory)).toEqual([])
    expect(displayTextProblems(directory)).toEqual([])
    expect(descriptionProblems(manifest)).toEqual([])
  })

  it("inserts the connector-hub row first, and the default rows after it", () => {
    const rows = patchRows(directory) as { id: string; name: string }[]
    expect(rows[0]).toEqual({ id: BASE_ROW_ID, name: BASE_PACKAGE })
    if (directoryName === DEFAULT_DIRECTORY) {
      expect(rows[1]).toEqual({ id: DEFAULT_ROW_ID, name: DEFAULT_PACKAGE })
      expect(rows.length).toBeGreaterThan(2)
      for (const row of rows.slice(2)) {
        expect(row.name.startsWith("@loutres/dsh-connectors-default/")).toBe(true)
      }
    } else {
      expect(rows).toHaveLength(1)
    }
  })
})

describe(BASE_DIRECTORY, () => {
  it("ships the connector-hub Host plugin row", async () => {
    const plugin = (await import("@loutres/dsh-connectors")) as {
      name?: unknown
      Config?: unknown
      apply?: unknown
    }
    expect(plugin.name).toBe(BASE_ROW_ID)
    expect(plugin.Config).toBeDefined()
    expect(typeof plugin.apply).toBe("function")
  })
})

describe(DEFAULT_DIRECTORY, () => {
  it("depends on the base package, as a dependency and not a peer", () => {
    expect(defaults.dependencies?.[BASE_PACKAGE]).toBe("workspace:*")
    expect(defaults.peerDependencies?.[BASE_PACKAGE]).toBeUndefined()
    expect(defaults.devDependencies?.[BASE_PACKAGE]).toBeUndefined()
  })

  it("ships a root row that loads its browser bundle after the platform's", async () => {
    const plugin = (await import("@loutres/dsh-connectors-default")) as { name?: unknown }
    expect(plugin.name).toBe(DEFAULT_ROW_ID)
    expect(defaults.dsh?.client?.inject).toContain(BASE_PACKAGE)
  })

  it("lists rows in its files", () => {
    expect(defaults.files).toContain("rows")
  })
})

describe("every package", () => {
  const manifests = [base, defaults]

  it("asks for the same version range of a shared dependency", () => {
    const ranges = new Map<string, Set<string>>()
    const fields = ["dependencies", "peerDependencies", "devDependencies"] as const
    for (const manifest of manifests) {
      for (const field of fields) {
        for (const [name, range] of Object.entries(manifest[field] ?? {})) {
          if (range.startsWith("workspace:")) continue
          ranges.set(name, (ranges.get(name) ?? new Set()).add(range))
        }
      }
    }
    const mixed = [...ranges]
      .filter(([, set]) => set.size > 1)
      .map(([name, set]) => `${name}: ${[...set].join(", ")}`)
    expect(mixed).toEqual([])
  })

  it("asks for a workspace package as workspace:*", () => {
    const other: string[] = []
    for (const manifest of manifests) {
      for (const field of ["dependencies", "peerDependencies", "devDependencies"] as const) {
        for (const [name, range] of Object.entries(manifest[field] ?? {})) {
          if (name.startsWith(`${SCOPE}/`) && range !== "workspace:*") {
            other.push(`${manifest.name} ${field}.${name}: ${range}`)
          }
        }
      }
    }
    expect(other).toEqual([])
  })

  it("pins every DSH package it names to the verified version", () => {
    const fields = ["dependencies", "peerDependencies", "devDependencies"] as const
    const unverified = manifests.flatMap((manifest) =>
      fields.flatMap((field) =>
        Object.entries(manifest[field] ?? {})
          .filter(([name, range]) => name.startsWith("@deepseek-ai/dsh") && range !== DSH_VERSION)
          .map(([name, range]) => `${manifest.name} ${field} ${name}@${range}`),
      ),
    )
    expect(unverified).toEqual([])
  })

  it("uses one engines.dsh range from DSH 0.3.0-rc.1 up to, but not including, DSH 0.5.0 prereleases", () => {
    const range = base.engines?.dsh ?? ""
    expect(range).toBe(">=0.3.0-rc.1 <0.5.0-0")
    expect(semver.validRange(range)).not.toBeNull()
    for (const version of [
      "0.3.0-rc.1",
      "0.3.0",
      "0.3.9",
      "0.4.0-alpha.1",
      "0.4.0-rc.1",
      "0.4.0",
      "0.4.9",
    ]) {
      expect(semver.satisfies(version, range, { includePrerelease: true })).toBe(true)
    }
    for (const version of ["0.5.0-0", "0.5.0-alpha.1", "0.5.0-rc.1", "0.5.0"]) {
      expect(semver.satisfies(version, range, { includePrerelease: true })).toBe(false)
    }
  })

  it("has an icon tile color no other package is close to", () => {
    const icons = [
      [BASE_DIRECTORY, join(baseDirectory, "icon.svg")],
      [DEFAULT_DIRECTORY, join(defaultDirectory, "icon.svg")],
    ] as const
    const tiles = icons.map(
      ([name, path]) => [name, tileColorOf(readFileSync(path, "utf8")) ?? "#000000"] as const,
    )
    const close: string[] = []
    for (const [index, [name, color]] of tiles.entries()) {
      for (const [other, otherColor] of tiles.slice(index + 1)) {
        if (colorDistance(color, otherColor) < MIN_TILE_DISTANCE) {
          close.push(`${name} ${color} ~ ${other} ${otherColor}`)
        }
      }
    }
    expect(close).toEqual([])
  })
})

describe("the root workspace", () => {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    name: string
    private?: boolean
    type?: string
    scripts?: Record<string, string>
  }

  it("runs build, typecheck, lint and test", () => {
    expect(manifest.name).toBe("dsh-connectors")
    expect(manifest.private).toBe(true)
    expect(manifest.type).toBe("module")
    for (const script of ["build", "typecheck", "lint", "test"]) {
      expect(manifest.scripts?.[script]).toBeDefined()
    }
  })

  it("runs the comment check as part of lint", () => {
    expect(manifest.scripts?.lint).toContain("node scripts/comments/check.mjs")
  })
})
