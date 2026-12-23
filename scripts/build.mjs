#!/usr/bin/env node
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { build, context } from "esbuild"
import { buildDeclarations } from "./build-declarations.mjs"
import { clientEntry, entryPointMap, packageEntries } from "./build-entries.mjs"
import { clientBuildOptions, splitHostBuildOptions } from "./build-options.mjs"
import { wrapClient } from "./client-bundle.mjs"
import { BASE_DIRECTORY, PACKAGE_DIRECTORIES } from "./package-kinds.mjs"

const root = fileURLToPath(new URL("..", import.meta.url))
const packagesRoot = join(root, "packages")
const watch = process.argv.includes("--watch")

function logged(label, onEnd = () => console.log(`rebuilt ${label}`)) {
  return {
    name: "log-build",
    setup(buildApi) {
      buildApi.onEnd(async (result) => {
        if (result.errors.length === 0) await onEnd(result)
      })
    },
  }
}

async function buildHost(directory, packageDir, outDir) {
  const entries = packageEntries(directory, packageDir)
  if (entries.length === 0) {
    console.log(`built ${directory}/lib (no host entries)`)
    return
  }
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

async function buildClient(directory, packageDir, outDir) {
  const entry = clientEntry(packageDir)
  if (entry === undefined) return
  const manifest = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8"))
  const outfile = join(outDir, "client.js")
  const label = `${directory}/lib/client.js`
  const write = async (result) => {
    await writeFile(outfile, wrapClient(manifest.name, result.outputFiles?.[0]?.text ?? ""))
  }
  const options = clientBuildOptions(entry)
  if (watch) {
    const buildContext = await context({
      ...options,
      plugins: [
        logged(label, async (result) => {
          await write(result)
          console.log(`rebuilt ${label}`)
        }),
      ],
    })
    await buildContext.watch()
  } else {
    await write(await build(options))
    console.log(`built ${label}`)
  }
}

async function buildPackage(directory) {
  const packageDir = join(packagesRoot, directory)
  const outDir = join(packageDir, "lib")
  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })
  await buildHost(directory, packageDir, outDir)
  await buildClient(directory, packageDir, outDir)
  if (directory === BASE_DIRECTORY) await buildDeclarations()
}

for (const directory of PACKAGE_DIRECTORIES) {
  await buildPackage(directory)
}

if (watch) {
  console.log("watching packages/*/src — press Ctrl+C to stop")
} else {
  console.log("build complete")
}
