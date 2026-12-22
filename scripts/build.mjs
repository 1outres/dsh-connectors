#!/usr/bin/env node
import { mkdir, rm } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { build, context } from "esbuild"
import { entryPointMap, packageEntries } from "./build-entries.mjs"
import { splitHostBuildOptions } from "./build-options.mjs"
import { PACKAGE_DIRECTORIES } from "./package-kinds.mjs"

const root = fileURLToPath(new URL("..", import.meta.url))
const packagesRoot = join(root, "packages")
const watch = process.argv.includes("--watch")

function logged(label) {
  return {
    name: "log-build",
    setup(buildApi) {
      buildApi.onEnd(async (result) => {
        if (result.errors.length === 0) console.log(`rebuilt ${label}`)
      })
    },
  }
}

async function buildPackage(directory) {
  const packageDir = join(packagesRoot, directory)
  const outDir = join(packageDir, "lib")
  const entries = packageEntries(directory, packageDir)
  await rm(outDir, { recursive: true, force: true })
  if (entries.length === 0) {
    console.log(`built ${directory}/lib (no entries)`)
    return
  }
  await mkdir(outDir, { recursive: true })
  const label = `${directory}/lib`
  const options = splitHostBuildOptions(entryPointMap(entries), outDir)
  if (watch) {
    const buildContext = await context({ ...options, plugins: [logged(label)] })
    await buildContext.watch()
  } else {
    await build(options)
    console.log(`built ${label} (${entries.length} entries)`)
  }
}

for (const directory of PACKAGE_DIRECTORIES) {
  await buildPackage(directory)
}

if (watch) {
  console.log("watching packages/*/src — press Ctrl+C to stop")
} else {
  console.log("build complete")
}
