import { readFileSync } from "node:fs"
import { join } from "node:path"
import semver from "semver"
import { BASE_PACKAGE, DEFAULT_PACKAGE } from "../package-kinds.mjs"

export const CONTRACT_VERSION_PATH = "packages/dsh-connectors/src/contract/hub.ts"

export function contractVersionOf(source) {
  const matches = [...source.matchAll(/^export const CONTRACT_VERSION = "([^"]*)"$/gm)]
  if (matches.length !== 1) {
    throw new Error(
      `${CONTRACT_VERSION_PATH} must have one line export const CONTRACT_VERSION = "<version>", found ${matches.length}`,
    )
  }
  return matches[0][1]
}

export function readContractVersion(root) {
  return contractVersionOf(readFileSync(join(root, CONTRACT_VERSION_PATH), "utf8"))
}

export function versionProblems(tag, manifests) {
  if (!tag.startsWith("v")) {
    return [`The tag ${tag} must start with v and name the package version (for example v1.2.3).`]
  }
  const version = tag.slice(1)
  if (semver.valid(version) === null) {
    return [`The tag ${tag} does not name a valid semver version.`]
  }
  return manifests
    .filter(({ manifest }) => manifest.version !== version)
    .map(
      ({ path, manifest }) =>
        `${path} has version ${manifest.version}, but the tag is ${tag}. Give every package the version ${version}.`,
    )
}

export function contractVersionProblems(contractVersion) {
  if (semver.valid(contractVersion) !== null) return []
  return [
    `CONTRACT_VERSION is "${contractVersion}", not a valid semver version. Give it a version such as 0.2.0.`,
  ]
}

export function baseDependencyProblems(manifests) {
  const base = manifests.find(({ manifest }) => manifest.name === BASE_PACKAGE)
  const defaults = manifests.find(({ manifest }) => manifest.name === DEFAULT_PACKAGE)
  const problems = []
  if (base === undefined) problems.push(`No package is named ${BASE_PACKAGE}.`)
  if (defaults === undefined) problems.push(`No package is named ${DEFAULT_PACKAGE}.`)
  if (base === undefined || defaults === undefined) return problems
  const range = defaults.manifest.dependencies?.[BASE_PACKAGE]
  if (range !== "workspace:*") {
    problems.push(
      `${defaults.path} dependencies.${BASE_PACKAGE} is ${range ?? "missing"}, not workspace:*. The default package must depend on the exact base version through workspace:*.`,
    )
  }
  return problems
}

export function releaseProblems(tag, manifests, contractVersion) {
  return [
    ...versionProblems(tag, manifests),
    ...contractVersionProblems(contractVersion),
    ...baseDependencyProblems(manifests),
  ]
}
