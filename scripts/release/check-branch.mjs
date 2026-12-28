#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { branchProblems } from "./branch.mjs"

const commit = process.argv[2]
if (!commit) {
  console.error("usage: check-branch.mjs <commit>   (for example $GITHUB_SHA)")
  process.exit(2)
}
const root = fileURLToPath(new URL("../..", import.meta.url))

function isAncestor(candidate, ref) {
  const result = spawnSync("git", ["merge-base", "--is-ancestor", candidate, ref], {
    cwd: root,
    stdio: "ignore",
  })
  if (result.error) throw result.error
  if (result.status === 0) return true
  if (result.status === 1) return false
  throw new Error(`git merge-base --is-ancestor ${candidate} ${ref} exited with ${result.status}`)
}

const refs = execFileSync(
  "git",
  ["for-each-ref", "--format=%(refname:short)", "refs/remotes/origin"],
  { cwd: root, encoding: "utf8" },
)
  .split("\n")
  .filter(Boolean)
if (refs.length === 0) {
  throw new Error("No origin branches found. Fetch origin and try again.")
}
const problems = branchProblems(commit, refs, isAncestor)
for (const problem of problems) console.error(`error: ${problem}`)
if (problems.length > 0) process.exit(1)
console.log(`${commit} is on origin/main or a release/* branch.`)
