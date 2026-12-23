import { builtinModules } from "node:module"
import { join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { build, type Metafile } from "esbuild"
import { describe, expect, it } from "vitest"
import { type PackageEntry, packageEntries } from "../scripts/build-entries.mjs"
import { hostBuildOptions } from "../scripts/build-options.mjs"
import {
  BASE_DIRECTORY,
  DEFAULT_DIRECTORY,
  PACKAGE_DIRECTORIES,
} from "../scripts/package-kinds.mjs"
import { defaultRowNames, type PackageManifest, readManifest } from "./support/packages"

const root = fileURLToPath(new URL("..", import.meta.url))

const packageOf = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/")

const isBuiltin = (specifier: string) =>
  specifier.startsWith("node:") || builtinModules.includes(packageOf(specifier))

function declaredBy(manifest: PackageManifest): Set<string> {
  return new Set([
    ...Object.keys(manifest.dependencies ?? {}),
    ...Object.keys(manifest.peerDependencies ?? {}),
  ])
}

async function metafileOf(entry: PackageEntry): Promise<Metafile> {
  const result = await build({
    ...hostBuildOptions(entry.path, "out.js"),
    absWorkingDir: root,
    write: false,
    metafile: true,
    logLevel: "silent",
  })
  if (result.metafile === undefined) throw new Error(`esbuild wrote no metafile for ${entry.path}`)
  return result.metafile
}

describe.each(PACKAGE_DIRECTORIES)("%s's host bundles", (directoryName) => {
  const packageDir = join(root, "packages", directoryName)
  const entries = packageEntries(directoryName, packageDir)

  it("build every source entry into one output", async () => {
    for (const entry of entries) {
      const metafile = await metafileOf(entry)
      expect(Object.keys(metafile.outputs)).toHaveLength(1)
    }
  })

  it("contain no other package's code", async () => {
    for (const entry of entries) {
      const metafile = await metafileOf(entry)
      const outside = Object.keys(metafile.inputs).filter((input) => {
        const relativePath = relative(packageDir, join(root, input))
        return relativePath.startsWith("..") || relativePath.startsWith(sep)
      })
      expect(outside).toEqual([])
    }
  })

  it("import at run time only packages their manifest installs", async () => {
    const manifest = readManifest(packageDir)
    const declared = declaredBy(manifest)
    for (const entry of entries) {
      const metafile = await metafileOf(entry)
      const imports = Object.values(metafile.outputs).flatMap((output) =>
        output.imports.filter((item) => item.external).map((item) => item.path),
      )
      const undeclared = imports.filter(
        (specifier) => !isBuiltin(specifier) && !declared.has(packageOf(specifier)),
      )
      expect(undeclared).toEqual([])
    }
  })
})

describe("the default package's entries", () => {
  it("hold the root row entry, the public modules and one entry for every default connector and provider row", () => {
    const names = defaultRowNames(root)
    expect(names.length).toBeGreaterThan(0)
    expect(
      packageEntries(DEFAULT_DIRECTORY, join(root, "packages", DEFAULT_DIRECTORY)).map(
        (entry) => entry.output,
      ),
    ).toEqual(["index", "mail-service", ...names.map((name) => `${name}/index`)])
  })
})

describe("the base package's entries", () => {
  it("include the connector-hub row entry and the public modules", () => {
    expect(
      packageEntries(BASE_DIRECTORY, join(root, "packages", BASE_DIRECTORY)).map(
        (entry) => entry.output,
      ),
    ).toEqual(["index", "contract", "mcp", "service"])
  })
})
