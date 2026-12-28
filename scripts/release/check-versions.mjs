#!/usr/bin/env node
import { fileURLToPath } from "node:url"
import { readContractVersion, releaseProblems } from "./versions.mjs"
import { workspaceManifests } from "./workspace.mjs"

const tag = process.argv[2]
if (!tag) {
  console.error("usage: check-versions.mjs <tag>   (the tag being released, e.g. v0.3.0)")
  process.exit(2)
}
const root = fileURLToPath(new URL("../..", import.meta.url))
const problems = releaseProblems(tag, workspaceManifests(root), readContractVersion(root))
for (const problem of problems) console.error(`error: ${problem}`)
if (problems.length > 0) process.exit(1)
console.log(`${tag}: the package versions, CONTRACT_VERSION and the base dependency are valid.`)
