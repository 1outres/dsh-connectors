import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { BASE_DIRECTORY } from "../scripts/package-kinds.mjs"
import { packedPaths } from "./support/pack"
import { readManifest } from "./support/packages"

const root = fileURLToPath(new URL("..", import.meta.url))
const baseDirectory = join(root, "packages", BASE_DIRECTORY)
const publicModules = ["index", "contract", "mcp", "service", "client"]

describe("the base package's TypeScript declarations", () => {
  it("ships a declaration next to every public JS module in its tarball", () => {
    const paths = packedPaths(baseDirectory)
    for (const name of publicModules) {
      expect(paths).toContain(`lib/${name}.d.ts`)
    }
    for (const path of [
      "lib/contract/index.d.ts",
      "lib/mcp/auth.d.ts",
      "lib/shared/secret-bytes.d.ts",
      "lib/client/index.d.ts",
    ]) {
      expect(paths).toContain(path)
    }
  })

  it("points every typed export at its declaration and its JS module", () => {
    const manifest = readManifest(baseDirectory)
    for (const name of ["", ...publicModules.slice(1)]) {
      const key = name === "" ? "." : `./${name}`
      const file = name === "" ? "index" : name
      expect(manifest.exports?.[key]).toEqual({
        types: `./lib/${file}.d.ts`,
        default: `./lib/${file}.js`,
      })
    }
  })
})
