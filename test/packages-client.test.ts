import { join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { build, type Metafile } from "esbuild"
import { describe, expect, it } from "vitest"
import { clientEntry } from "../scripts/build-entries.mjs"
import { CLIENT_EXTERNALS, clientBuildOptions } from "../scripts/build-options.mjs"
import { wrapClient } from "../scripts/client-bundle.mjs"
import { BASE_DIRECTORY, BASE_PACKAGE, PACKAGE_DIRECTORIES } from "../scripts/package-kinds.mjs"
import { readManifest } from "./support/packages"

const root = fileURLToPath(new URL("..", import.meta.url))
const baseDirectory = join(root, "packages", BASE_DIRECTORY)

async function clientMetafile(entry: string): Promise<Metafile> {
  const result = await build({
    ...clientBuildOptions(entry),
    absWorkingDir: root,
    metafile: true,
    logLevel: "silent",
  })
  if (result.metafile === undefined) throw new Error(`esbuild wrote no metafile for ${entry}`)
  return result.metafile
}

describe("the client wrapper", () => {
  it("registers the bundle as a lazy factory named after the package", () => {
    const loaded: { id: string; exports: unknown }[] = []
    const window = {
      __ModuleLoader__: {
        load(module: { id: string; factory(require: (id: string) => unknown): unknown }) {
          loaded.push({ id: module.id, exports: module.factory(() => ({})) })
        },
      },
    }
    new Function("window", wrapClient(BASE_PACKAGE, "exports.answer = 42;"))(window)
    expect(loaded).toEqual([{ id: BASE_PACKAGE, exports: { answer: 42 } }])
  })
})

describe.each(PACKAGE_DIRECTORIES)("%s's client", (directoryName) => {
  const packageDir = join(root, "packages", directoryName)
  const entry = clientEntry(packageDir)
  const manifest = readManifest(packageDir)

  it("is declared in the manifest exactly when the package has a client entry", () => {
    expect(manifest.exports?.["./client"]).toEqual(
      entry === undefined
        ? undefined
        : directoryName === BASE_DIRECTORY
          ? { types: "./lib/client.d.ts", default: "./lib/client.js" }
          : "./lib/client.js",
    )
    expect(manifest.dsh?.client?.platform).toBe(entry === undefined ? undefined : "web")
  })

  it.runIf(entry !== undefined)(
    "requires at run time only the shared browser modules",
    async () => {
      const metafile = await clientMetafile(entry as string)
      const imports = Object.values(metafile.outputs).flatMap((output) =>
        output.imports.filter((item) => item.external).map((item) => item.path),
      )
      const allowed = (specifier: string) =>
        CLIENT_EXTERNALS.some((external) =>
          external.endsWith("/*")
            ? specifier.startsWith(external.slice(0, -1))
            : specifier === external,
        )
      expect(imports.filter((specifier) => !allowed(specifier))).toEqual([])
    },
  )

  it.runIf(entry !== undefined)("bundles no Host code", async () => {
    const metafile = await clientMetafile(entry as string)
    const hostInputs = Object.keys(metafile.inputs).filter((input) =>
      relative(packageDir, join(root, input)).split(sep).includes("host"),
    )
    expect(hostInputs).toEqual([])
  })
})

describe(BASE_DIRECTORY, () => {
  it("has a client entry", () => {
    expect(clientEntry(baseDirectory)).toBe(join(baseDirectory, "src", "client", "index.tsx"))
  })
})
