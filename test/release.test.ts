import { fileURLToPath } from "node:url"
import { CONTRACT_VERSION } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { BASE_PACKAGE, DEFAULT_PACKAGE } from "../scripts/package-kinds.mjs"
import { branchProblems } from "../scripts/release/branch.mjs"
import { packedManifestProblems, packedProblems } from "../scripts/release/packed.mjs"
import { publishReport, registryStates } from "../scripts/release/registry.mjs"
import {
  baseDependencyProblems,
  contractVersionOf,
  contractVersionProblems,
  readContractVersion,
  releaseProblems,
  versionProblems,
} from "../scripts/release/versions.mjs"
import { workspaceManifests, workspaceVersion } from "../scripts/release/workspace.mjs"

const root = fileURLToPath(new URL("..", import.meta.url))
const manifests = workspaceManifests(root)
const version = workspaceVersion(manifests)

describe("workspaceVersion", () => {
  it("returns the one version every package has", () => {
    expect(
      workspaceVersion([
        { path: "packages/a/package.json", manifest: { name: "@loutres/a", version: "1.2.3" } },
        { path: "packages/b/package.json", manifest: { name: "@loutres/b", version: "1.2.3" } },
      ]),
    ).toBe("1.2.3")
  })

  it("refuses packages with more than one version", () => {
    expect(() =>
      workspaceVersion([
        { path: "packages/a/package.json", manifest: { name: "@loutres/a", version: "1.2.3" } },
        { path: "packages/b/package.json", manifest: { name: "@loutres/b", version: "1.2.2" } },
      ]),
    ).toThrow(/1\.2\.3, 1\.2\.2/)
  })
})

describe("versionProblems", () => {
  const packages = [
    { path: "packages/a/package.json", manifest: { name: "@loutres/a", version: "1.2.3" } },
    { path: "packages/b/package.json", manifest: { name: "@loutres/b", version: "1.2.3" } },
  ]

  it("accepts a tag equal to every package version", () => {
    expect(versionProblems("v1.2.3", packages)).toEqual([])
  })

  it("names a package whose version differs from the tag", () => {
    const problems = versionProblems("v1.2.3", [
      packages[0],
      { path: "packages/b/package.json", manifest: { name: "@loutres/b", version: "1.2.2" } },
    ])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(
      /^packages\/b\/package\.json has version 1\.2\.2, but the tag is v1\.2\.3\./,
    )
  })

  it("refuses a tag that does not start with v", () => {
    expect(versionProblems("1.2.3", packages)).toHaveLength(1)
  })

  it("refuses a tag that does not name a semver version", () => {
    expect(versionProblems("vnext", packages)).toHaveLength(1)
  })
})

describe("contractVersionOf", () => {
  it("reads CONTRACT_VERSION from the base package source", () => {
    expect(contractVersionOf('export const CONTRACT_VERSION = "1.2.3"\n')).toBe("1.2.3")
  })

  it("refuses a source without one CONTRACT_VERSION line", () => {
    expect(() => contractVersionOf("export const OTHER = 1\n")).toThrow(/CONTRACT_VERSION/)
    expect(() =>
      contractVersionOf(
        'export const CONTRACT_VERSION = "1.0.0"\nexport const CONTRACT_VERSION = "1.0.1"\n',
      ),
    ).toThrow(/CONTRACT_VERSION/)
  })
})

describe("contractVersionProblems", () => {
  it("accepts a valid semver, also one older than the package version", () => {
    expect(contractVersionProblems("0.1.0")).toEqual([])
    expect(contractVersionProblems("1.2.3-rc.1")).toEqual([])
  })

  it("refuses a string that is not valid semver", () => {
    const problems = contractVersionProblems("0.2")
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/CONTRACT_VERSION/)
  })
})

describe("the base package's contract version", () => {
  it("reads the version the package exports, and it is valid semver", () => {
    const contract = readContractVersion(root)
    expect(contract).toBe(CONTRACT_VERSION)
    expect(contractVersionProblems(contract)).toEqual([])
  })
})

describe("baseDependencyProblems", () => {
  const base = {
    path: "packages/dsh-connectors/package.json",
    manifest: { name: BASE_PACKAGE, version: "1.2.3" },
  }
  const defaults = (dependencies?: Record<string, string>) => ({
    path: "packages/dsh-connectors-default/package.json",
    manifest: { name: DEFAULT_PACKAGE, version: "1.2.3", dependencies },
  })

  it("accepts workspace:* on the base package", () => {
    expect(baseDependencyProblems([base, defaults({ [BASE_PACKAGE]: "workspace:*" })])).toEqual([])
  })

  it("refuses another range on the base package", () => {
    const problems = baseDependencyProblems([base, defaults({ [BASE_PACKAGE]: "^1.2.3" })])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain("workspace:*")
  })

  it("refuses a missing base dependency", () => {
    const problems = baseDependencyProblems([base, defaults({})])
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain("missing")
  })

  it("refuses a tree without the base package", () => {
    expect(baseDependencyProblems([defaults({ [BASE_PACKAGE]: "workspace:*" })])).toHaveLength(1)
  })
})

describe("the release tree", () => {
  it("accepts the tag of its package version, the contract version and the base dependency", () => {
    expect(releaseProblems(`v${version}`, manifests, readContractVersion(root))).toEqual([])
  })
})

describe("branchProblems", () => {
  const commit = "abc123"

  it("accepts a commit on main", () => {
    expect(branchProblems(commit, ["origin/main"], () => true)).toEqual([])
  })

  it("accepts a commit on a release branch", () => {
    expect(
      branchProblems(
        commit,
        ["origin/main", "origin/release/0.3"],
        (_, ref) => ref === "origin/release/0.3",
      ),
    ).toEqual([])
  })

  it("ignores a branch that is not main or release/*", () => {
    expect(branchProblems(commit, ["origin/feature/x"], () => true)).toHaveLength(1)
  })

  it("names the commit when no allowed branch contains it", () => {
    const problems = branchProblems(commit, ["origin/main", "origin/release/0.3"], () => false)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(commit)
    expect(problems[0]).toContain("main")
    expect(problems[0]).toContain("release/*")
  })
})

describe("packedManifestProblems", () => {
  it("accepts exact dependencies and caret peers of the release version", () => {
    const manifest = {
      name: "@loutres/x",
      version: "1.2.3",
      dependencies: { "@loutres/a": "1.2.3", zod: "4.4.3" },
      peerDependencies: { "@loutres/core": "^1.2.3" },
      devDependencies: { "@loutres/core": "1.2.3" },
    }
    expect(
      packedManifestProblems(manifest, "1.2.3", new Set(["@loutres/a", "@loutres/core"])),
    ).toEqual([])
  })

  it("names a workspace range left in the tarball and a range of another version", () => {
    const manifest = {
      name: "@loutres/x",
      version: "1.2.3",
      dependencies: { "@loutres/a": "workspace:*" },
      peerDependencies: { "@loutres/core": "^1.2.0" },
    }
    expect(
      packedManifestProblems(manifest, "1.2.3", new Set(["@loutres/a", "@loutres/core"])),
    ).toEqual([
      "@loutres/x: dependencies.@loutres/a is still workspace:* in the tarball",
      "@loutres/x: peerDependencies.@loutres/core is ^1.2.0, not ^1.2.3",
    ])
  })

  it("leaves an @loutres dependency outside the workspace at its own range", () => {
    const manifest = {
      name: "@loutres/x",
      version: "1.2.3",
      dependencies: { "@loutres/dsh-connectors": "^0.2.0" },
    }
    expect(packedManifestProblems(manifest, "1.2.3", new Set())).toEqual([])
  })
})

describe("the workspace's tarballs", () => {
  it("name the release version for every @loutres dependency", () => {
    expect(packedProblems(root, version)).toEqual([])
  }, 120_000)
})

describe("the report after a failed publish", () => {
  const packages = [
    { path: "packages/a/package.json", manifest: { name: "@loutres/a", version: "1.0.1" } },
    { path: "packages/b/package.json", manifest: { name: "@loutres/b", version: "1.0.1" } },
    { path: "packages/c/package.json", manifest: { name: "@loutres/c", version: "1.0.1" } },
  ]
  const packuments: Record<string, { versions: Record<string, unknown> } | null> = {
    "@loutres/a": { versions: { "1.0.0": {}, "1.0.1": {} } },
    "@loutres/b": { versions: { "1.0.0": {} } },
    "@loutres/c": null,
  }

  it("names what npm serves and what it does not", async () => {
    const states = await registryStates(packages, async (name) => packuments[name] ?? null)
    expect(states.map((state) => state.served)).toEqual([true, false, false])
    const report = publishReport(states)
    expect(report.lines).toEqual([
      "- @loutres/a@1.0.1: on npm",
      "- @loutres/b@1.0.1: not on npm",
      "- @loutres/c@1.0.1: not on npm",
    ])
    expect(report.advice.join(" ")).toContain("@loutres/b@1.0.1")
    expect(report.advice.join(" ")).toContain("Staged Packages")
  })

  it("has no advice once npm serves every package", async () => {
    const states = await registryStates(
      packages.slice(0, 1),
      async (name) => packuments[name] ?? null,
    )
    expect(publishReport(states).advice).toEqual([])
  })
})
