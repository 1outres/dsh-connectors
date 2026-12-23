import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { parse } from "yaml"
import { clientEntry } from "../../scripts/build-entries.mjs"
import {
  BASE_DIRECTORY,
  DEFAULT_DIRECTORY,
  ROW_RESOURCES_DIRECTORY,
  SCOPE,
} from "../../scripts/package-kinds.mjs"

export interface PackageManifest {
  name: string
  version: string
  description?: string
  keywords?: string[]
  license?: string
  main?: string
  type?: string
  repository?: { type?: string; url?: string; directory?: string }
  exports?: Record<string, string>
  files?: string[]
  scripts?: Record<string, string>
  engines?: Record<string, string>
  dependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  dsh?: { bundle?: { patch?: string[] }; client?: { platform?: string; inject?: string[] } }
}

export interface DisplayLocale {
  meta?: { title?: unknown; description?: unknown }
  [key: string]: unknown
}

export const REPOSITORY_URL = "git+https://github.com/1outres/dsh-connectors.git"
export const DISPLAY_LANGUAGES = ["en", "ja"] as const
export const ICON_SIZE = 64
export const MAX_ICON_BYTES = 256 * 1024
export const BUILD_SCRIPT = "node ../../scripts/build.mjs"
export const REQUIRED_FILES = ["lib", "src", "cordis.patch.yml", "locale/*.json", "icon.svg"]

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T
}

export function readManifest(directory: string): PackageManifest {
  return readJson<PackageManifest>(join(directory, "package.json"))
}

export function rowSourceDirectory(root: string, row: string): string {
  return join(root, "packages", DEFAULT_DIRECTORY, "src", row)
}

export function rowResourceDirectory(root: string, row: string): string {
  return join(root, "packages", DEFAULT_DIRECTORY, ROW_RESOURCES_DIRECTORY, row)
}

export function readLocale(directory: string, language: string): DisplayLocale | undefined {
  const path = join(directory, "locale", `${language}.json`)
  return existsSync(path) ? readJson<DisplayLocale>(path) : undefined
}

function sortedKeys(record: object): string[] {
  return Object.keys(record).sort()
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

function missingFrom(list: readonly string[] | undefined, required: readonly string[]): string[] {
  return required.filter((entry) => !(list ?? []).includes(entry))
}

function baseModuleNames(root: string): string[] {
  const directory = join(root, "packages", BASE_DIRECTORY, "src", "modules")
  if (!existsSync(directory)) return []
  return readdirSync(directory)
    .filter((file) => file.endsWith(".ts"))
    .map((file) => file.slice(0, -".ts".length))
    .sort()
}

export function defaultRowNames(root: string): string[] {
  const directory = join(root, "packages", DEFAULT_DIRECTORY, "src")
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(directory, entry.name, "index.ts")))
    .map((entry) => entry.name)
    .sort()
}

export type ExportTarget = string | { readonly types: string; readonly default: string }

const typedExport = (name: string): ExportTarget => ({
  types: `./lib/${name}.d.ts`,
  default: `./lib/${name}.js`,
})

export function expectedExports(root: string, directoryName: string): Record<string, ExportTarget> {
  const exports: Record<string, ExportTarget> = {}
  if (existsSync(join(root, "packages", directoryName, "src", "index.ts"))) {
    exports["."] = directoryName === BASE_DIRECTORY ? typedExport("index") : "./lib/index.js"
  }
  if (directoryName === BASE_DIRECTORY) {
    for (const name of baseModuleNames(root)) exports[`./${name}`] = typedExport(name)
  }
  if (clientEntry(join(root, "packages", directoryName)) !== undefined) {
    exports["./client"] =
      directoryName === BASE_DIRECTORY ? typedExport("client") : "./lib/client.js"
  }
  exports["./cordis.patch.yml"] = "./cordis.patch.yml"
  exports["./locale/*.json"] = "./locale/*.json"
  exports["./icon"] = "./icon.svg"
  if (directoryName === DEFAULT_DIRECTORY) {
    for (const row of defaultRowNames(root)) {
      exports[`./${row}`] = `./lib/${row}/index.js`
      exports[`./${row}/icon`] = `./${ROW_RESOURCES_DIRECTORY}/${row}/icon.svg`
      exports[`./${row}/locale/*.json`] = `./${ROW_RESOURCES_DIRECTORY}/${row}/locale/*.json`
    }
  }
  exports["./package.json"] = "./package.json"
  return exports
}

export function commonManifestProblems(
  directory: string,
  directoryName: string,
  reference: PackageManifest,
  license = "MIT",
): string[] {
  const manifest = readManifest(directory)
  const problems: string[] = []
  if (manifest.name !== `${SCOPE}/${directoryName}`) problems.push(`name is ${manifest.name}`)
  if (manifest.version !== reference.version) problems.push(`version ${manifest.version} differs`)
  if (manifest.type !== "module") problems.push("type is not module")
  if (manifest.license !== license) problems.push(`license is not ${license}`)
  if (!existsSync(join(directory, "LICENSE"))) problems.push("LICENSE file is missing")
  if (manifest.repository?.url !== REPOSITORY_URL) problems.push("repository url differs")
  if (manifest.repository?.directory !== `packages/${directoryName}`) {
    problems.push("repository directory differs")
  }
  if (JSON.stringify(manifest.engines) !== JSON.stringify(reference.engines)) {
    problems.push("engines differ")
  }
  if (
    JSON.stringify(manifest.engines) !==
    JSON.stringify({
      dsh: ">=0.3.0-rc.1 <0.4.0-0",
      node: "^24.22.3",
    })
  ) {
    problems.push("engines are not the shared DSH and Node ranges")
  }
  if (manifest.exports?.["./package.json"] !== "./package.json") {
    problems.push("exports lacks ./package.json")
  }
  if (manifest.scripts?.prepublishOnly !== BUILD_SCRIPT) problems.push("prepublishOnly differs")
  if (JSON.stringify(manifest.dsh?.bundle?.patch) !== JSON.stringify(["./cordis.patch.yml"])) {
    problems.push("dsh.bundle.patch is not [./cordis.patch.yml]")
  }
  if (manifest.exports?.["./locale/*.json"] !== "./locale/*.json") {
    problems.push("exports lacks ./locale/*.json")
  }
  if (manifest.exports?.["./icon"] !== "./icon.svg") problems.push("exports lacks ./icon")
  if (manifest.exports?.["./cordis.patch.yml"] !== "./cordis.patch.yml") {
    problems.push("exports lacks ./cordis.patch.yml")
  }
  if (manifest.peerDependencies?.["@deepseek-ai/cordis"] === undefined) {
    problems.push("peerDependencies lacks @deepseek-ai/cordis")
  }
  for (const keyword of missingFrom(manifest.keywords, ["dsh", "dsh-plugin", "deepseek-harness"])) {
    problems.push(`keywords lack ${keyword}`)
  }
  for (const file of missingFrom(manifest.files, REQUIRED_FILES)) {
    problems.push(`files lacks ${file}`)
  }
  return problems
}

export function patchRows(directory: string): unknown[] {
  const patch = parse(readFileSync(join(directory, "cordis.patch.yml"), "utf8")) as unknown
  if (!Array.isArray(patch) || patch.length !== 1) return []
  const insert = (patch[0] as { insert?: unknown }).insert
  return Array.isArray(insert) ? insert : []
}

export function displayResourceProblems(directory: string): string[] {
  const problems: string[] = []
  const locales = DISPLAY_LANGUAGES.map(
    (language) => [language, readLocale(directory, language)] as const,
  )
  for (const [language, locale] of locales) {
    if (locale === undefined) {
      problems.push(`locale/${language}.json is missing`)
      continue
    }
    if (!nonEmpty(locale.meta?.title)) problems.push(`locale/${language}.json lacks meta.title`)
    if (!nonEmpty(locale.meta?.description)) {
      problems.push(`locale/${language}.json lacks meta.description`)
    }
  }
  const [, english] = locales[0]
  for (const [language, locale] of locales.slice(1)) {
    if (english === undefined || locale === undefined) continue
    if (JSON.stringify(sortedKeys(locale)) !== JSON.stringify(sortedKeys(english))) {
      problems.push(`locale/${language}.json keys differ from en`)
    }
  }
  problems.push(...iconProblems(directory, english?.meta?.title))
  return problems
}

function iconProblems(directory: string, title: unknown): string[] {
  const path = join(directory, "icon.svg")
  if (!existsSync(path)) return ["icon.svg is missing"]
  const problems: string[] = []
  if (statSync(path).size > MAX_ICON_BYTES) problems.push("icon.svg exceeds 256 KiB")
  const svg = readFileSync(path, "utf8")
  const open = /^<svg\b[^>]*>/.exec(svg.trimStart())?.[0]
  if (open === undefined) return [...problems, "icon.svg does not start with <svg>"]
  for (const attribute of [
    'xmlns="http://www.w3.org/2000/svg"',
    `width="${ICON_SIZE}"`,
    `height="${ICON_SIZE}"`,
    `viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}"`,
    'role="img"',
  ]) {
    if (!open.includes(attribute)) problems.push(`icon.svg <svg> lacks ${attribute}`)
  }
  if (!svg.trimEnd().endsWith("</svg>")) problems.push("icon.svg does not end with </svg>")
  if (tileColorOf(svg) === undefined) problems.push("icon.svg has no background tile")
  const iconTitle = /<title\b[^>]*>([^<]*)<\/title>/.exec(svg)?.[1]
  if (iconTitle !== title) problems.push(`icon.svg title "${iconTitle}" differs from "${title}"`)
  return problems
}

export function tileColorOf(svg: string): string | undefined {
  return /<rect x="2" y="2" width="60" height="60" rx="14" fill="(#[0-9A-Fa-f]{6})"\s*\/>/.exec(
    svg,
  )?.[1]
}

export function descriptionProblems(manifest: PackageManifest): string[] {
  if (!nonEmpty(manifest.description) || manifest.description.includes("TODO")) {
    return ["package.json description is a placeholder"]
  }
  return manifest.description.includes("DeepSeek Harness")
    ? []
    : ["package.json description does not name DeepSeek Harness"]
}

export function displayTextProblems(directory: string): string[] {
  const problems: string[] = []
  const english = readLocale(directory, "en")
  const japanese = readLocale(directory, "ja")
  for (const text of [
    english?.meta?.title,
    english?.meta?.description,
    japanese?.meta?.description,
  ]) {
    if (typeof text === "string" && text.includes("TODO"))
      problems.push(`placeholder text: ${text}`)
  }
  const title = english?.meta?.title
  if (typeof title === "string") {
    const capitalized = title
      .replaceAll("DeepSeek Harness", "harness")
      .split(" ")
      .slice(1)
      .filter((word) => /^[A-Z][a-z]/.test(word))
    if (capitalized.length > 0) problems.push(`title is not sentence case: ${title}`)
  }
  if (japanese !== undefined && /\bSession\b/.test(JSON.stringify(japanese))) {
    problems.push("ja text writes Session instead of セッション")
  }
  return problems
}

export function colorDistance(left: string, right: string): number {
  const channels = (color: string) =>
    [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16))
  const [a, b] = [channels(left), channels(right)]
  return Math.hypot(...a.map((value, index) => value - (b[index] ?? 0)))
}
