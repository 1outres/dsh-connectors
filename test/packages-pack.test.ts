import { readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"
import { unpackedPaths } from "./support/pack"
import { readManifest } from "./support/packages"

const root = fileURLToPath(new URL("..", import.meta.url))
const packageDirectories = readdirSync(join(root, "packages")).sort()
const packages = (name: string) => join(root, "packages", name)

describe.each(packageDirectories)("%s's tarball", (directoryName) => {
  it("has every tracked file its files field names", () => {
    const directory = packages(directoryName)
    expect(unpackedPaths(directory, readManifest(directory))).toEqual([])
  })
})
