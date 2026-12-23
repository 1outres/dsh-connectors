import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { BASE_DIRECTORY, DEFAULT_DIRECTORY } from "./package-kinds.mjs"

function moduleNames(directory) {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".ts"))
    .map((entry) => entry.name.slice(0, -".ts".length))
    .sort()
}

function baseEntries(packageDir) {
  const src = join(packageDir, "src")
  const index = join(src, "index.ts")
  const entries = existsSync(index) ? [{ output: "index", path: index }] : []
  for (const name of moduleNames(join(src, "modules"))) {
    entries.push({ output: name, path: join(src, "modules", `${name}.ts`) })
  }
  return entries
}

function defaultEntries(packageDir) {
  const src = join(packageDir, "src")
  if (!existsSync(src)) return []
  const index = join(src, "index.ts")
  const root = existsSync(index) ? [{ output: "index", path: index }] : []
  const modules = moduleNames(join(src, "modules")).map((name) => ({
    output: name,
    path: join(src, "modules", `${name}.ts`),
  }))
  return [...root, ...modules, ...rowEntries(src)]
}

function rowEntries(src) {
  return readdirSync(src, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(src, entry.name, "index.ts")))
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({ output: `${name}/index`, path: join(src, name, "index.ts") }))
}

export function packageEntries(directoryName, packageDir) {
  switch (directoryName) {
    case BASE_DIRECTORY:
      return baseEntries(packageDir)
    case DEFAULT_DIRECTORY:
      return defaultEntries(packageDir)
    default:
      throw new Error(`unknown package ${directoryName}`)
  }
}

export function entryPointMap(entries) {
  return Object.fromEntries(entries.map((entry) => [entry.output, entry.path]))
}

export const CLIENT_EXTENSIONS = ["tsx", "ts"]

export function clientEntry(packageDir) {
  return CLIENT_EXTENSIONS.map((extension) =>
    join(packageDir, "src", "client", `index.${extension}`),
  ).find((path) => existsSync(path))
}
