import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

export function workspaceManifests(root) {
  return readdirSync(join(root, "packages"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => {
      const path = `packages/${name}/package.json`
      return { path, manifest: JSON.parse(readFileSync(join(root, path), "utf8")) }
    })
}

export function workspaceVersion(manifests) {
  const versions = [...new Set(manifests.map(({ manifest }) => manifest.version))]
  if (versions.length !== 1) {
    throw new Error(
      `The packages have versions ${versions.join(", ")}; give every package one version first.`,
    )
  }
  return versions[0]
}
