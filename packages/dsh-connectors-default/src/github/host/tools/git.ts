import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import { accessOf, type GitHubAccess } from "../access"
import type { GitHubContentsFile, GitHubRelease } from "../github/answers"
import { releaseData } from "../model/present"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import { branchName, checkedPath, refName, text } from "../model/text"
import {
  branchOrNull,
  NOTIFY,
  notFound,
  RepoFactsSchema,
  recordOwn,
  repoArgs,
  repoFactsOf,
  repoPreviewFields,
  repositoryParameter,
  sameAudience,
  type ToolContext,
  tool,
} from "./kit"

const MAX_FILE_BYTES = 1_048_576

const BranchSnapshotSchema = z
  .object({
    repository: RepoFactsSchema,
    name: z.string(),
    from: z.string(),
    fromSha: z.string(),
  })
  .strip()

const FileSnapshotSchema = z
  .object({
    repository: RepoFactsSchema,
    branch: z.string(),
    path: z.string(),
    sha: z.string().nullable(),
    size: z.number().int().nullable(),
  })
  .strip()

const ReleaseSnapshotSchema = z
  .object({
    repository: RepoFactsSchema,
    tag: z.string(),
    target: z.string(),
    targetSha: z.string(),
  })
  .strip()

async function releaseOrNull(
  access: GitHubAccess,
  owner: string,
  repo: string,
  tag: string,
  signal: AbortSignal,
): Promise<GitHubRelease | null> {
  try {
    return await access.client.releaseByTag(owner, repo, tag, signal)
  } catch (error) {
    if (notFound(error)) return null
    throw error
  }
}

async function fileOrNull(
  access: GitHubAccess,
  owner: string,
  repo: string,
  path: string,
  ref: string,
  signal: AbortSignal,
): Promise<GitHubContentsFile | null> {
  try {
    const found = await access.client.contents(owner, repo, path, ref, signal)
    if (found.kind === "directory") throw new Error("this path is a directory; use a file path")
    return found.file
  } catch (error) {
    if (notFound(error)) return null
    throw error
  }
}

function fileFields(
  snapshot: z.infer<typeof FileSnapshotSchema>,
  args: { readonly message: string; readonly content?: string },
) {
  const exists = snapshot.sha !== null
  return [
    ...repoPreviewFields(snapshot.repository),
    { label: "Branch", value: snapshot.branch },
    { label: "File", value: snapshot.path },
    { label: "Change", value: exists ? "update the file" : "create a new file" },
    ...(snapshot.size === null ? [] : [{ label: "Current size", value: `${snapshot.size} bytes` }]),
    ...(args.content === undefined
      ? []
      : [{ label: "New size", value: `${Buffer.byteLength(args.content, "utf8")} bytes` }]),
    { label: "Commit message", value: oneLine(args.message) },
    { label: "Visible", value: "the commit is visible to people who can read the repository" },
  ]
}

export function gitTools(context: ToolContext): ConnectorTool<GitHubAccess, undefined>[] {
  return [
    tool({
      name: "create_branch",
      description: `Create a branch in a GitHub repository from a branch, tag or commit. Asks you first. The branch is visible to people who can read the repository.`,
      parameters: {
        repository: repositoryParameter,
        name: { type: "string", required: true, description: "The new branch name." },
        from: {
          type: "string",
          required: true,
          description: "The branch, tag or commit SHA to start from.",
        },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const name = branchName(args.name)
        const from = refName(args.from)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if ((await branchOrNull(access, owner, repo, name, run.signal)) !== null) {
          throw new Error(`the branch ${name} already exists`)
        }
        const fromSha = await access.client.branchSha(owner, repo, from, run.signal)
        return { repository: repoFactsOf(repository), name, from, fromSha }
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(BranchSnapshotSchema, snapshot)
        return {
          title: "Create this GitHub branch?",
          fields: [
            ...repoPreviewFields(shown.repository),
            { label: "Branch", value: shown.name },
            { label: "From", value: `${shown.from} (${shown.fromSha})` },
            { label: "Visible", value: "people who can read the repository can see the branch" },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(BranchSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        if ((await branchOrNull(access, owner, repo, shown.name, run.signal)) !== null) {
          return {
            proceed: false as const,
            reason: "the branch was created by someone else since it was shown for approval",
          }
        }
        const fromSha = await access.client.branchSha(owner, repo, shown.from, run.signal)
        return fromSha === shown.fromSha
          ? { proceed: true }
          : {
              proceed: false as const,
              reason: "the start of the branch moved since it was shown for approval",
            }
      },
      async execute(args, run) {
        const name = branchName(args.name)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const snapshot = approvedSnapshot(BranchSnapshotSchema, run)
        const fromSha =
          snapshot?.fromSha ??
          (await access.client.branchSha(owner, repo, refName(args.from), run.signal))
        const result = await access.client.createBranch(owner, repo, name, fromSha, run.signal)
        return {
          text: `Created branch ${name} at ${result.sha}.`,
          data: { branch: { name, sha: result.sha } },
        }
      },
    }),
    tool({
      name: "write_file",
      description: `Create or change a text file in a GitHub repository with one commit through the contents API. Asks you first. Only UTF-8 text up to 1 MiB is supported. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        path: { type: "string", required: true, description: "The file path in the repository." },
        branch: { type: "string", required: true, description: "The branch to commit to." },
        content: { type: "string", required: true, description: "The complete new text." },
        message: { type: "string", required: true, description: "The commit message." },
      },
      permission: { default: "ask" },
      exclusive: "contents",
      snapshot: async (args, run) => {
        const path = checkedPath(args.path, false)
        const branch = branchName(args.branch)
        text(args.message, "message")
        if (Buffer.byteLength(args.content, "utf8") > MAX_FILE_BYTES) {
          throw new Error(`content must be at most ${MAX_FILE_BYTES} bytes`)
        }
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if ((await branchOrNull(access, owner, repo, branch, run.signal)) === null) {
          throw new Error(`the branch ${branch} does not exist`)
        }
        const file = await fileOrNull(access, owner, repo, path, branch, run.signal)
        return {
          repository: repoFactsOf(repository),
          branch,
          path,
          sha: file === null ? null : file.sha,
          size: file === null ? null : file.size,
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(FileSnapshotSchema, snapshot)
        return {
          title: "Write this GitHub file?",
          fields: fileFields(shown, args),
          body: args.content,
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(FileSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        if ((await branchOrNull(access, owner, repo, shown.branch, run.signal)) === null) {
          return {
            proceed: false as const,
            reason: "the branch is gone since it was shown for approval",
          }
        }
        const file = await fileOrNull(access, owner, repo, shown.path, shown.branch, run.signal)
        const now = file === null ? null : file.sha
        return now === shown.sha
          ? { proceed: true }
          : {
              proceed: false as const,
              reason: "the file changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const path = checkedPath(args.path, false)
        const branch = branchName(args.branch)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const snapshot = approvedSnapshot(FileSnapshotSchema, run)
        let sha = snapshot?.sha ?? null
        if (snapshot === undefined) {
          const file = await fileOrNull(access, owner, repo, path, branch, run.signal)
          sha = file === null ? null : file.sha
        }
        const result = await access.client.writeFile(
          owner,
          repo,
          path,
          {
            message: args.message,
            content: args.content,
            branch,
            ...(sha === null ? {} : { sha }),
          },
          run.signal,
        )
        return {
          text: `Wrote ${path} on ${branch} in commit ${result.commit.sha}.`,
          data: {
            path,
            commit: {
              sha: result.commit.sha,
              ...(result.commit.htmlUrl === undefined ? {} : { htmlUrl: result.commit.htmlUrl }),
            },
          },
        }
      },
    }),
    tool({
      name: "delete_file",
      description: `Delete a text file from a GitHub repository with one commit through the contents API. Asks you first. It refuses if the file changed since it was shown. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        path: { type: "string", required: true, description: "The file path in the repository." },
        branch: { type: "string", required: true, description: "The branch to commit to." },
        message: { type: "string", required: true, description: "The commit message." },
      },
      permission: { default: "ask" },
      exclusive: "contents",
      snapshot: async (args, run) => {
        const path = checkedPath(args.path, false)
        const branch = branchName(args.branch)
        text(args.message, "message")
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if ((await branchOrNull(access, owner, repo, branch, run.signal)) === null) {
          throw new Error(`the branch ${branch} does not exist`)
        }
        const file = await fileOrNull(access, owner, repo, path, branch, run.signal)
        if (file === null) throw new Error(`the file ${path} does not exist on ${branch}`)
        return {
          repository: repoFactsOf(repository),
          branch,
          path,
          sha: file.sha,
          size: file.size,
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(FileSnapshotSchema, snapshot)
        return {
          title: "Delete this GitHub file?",
          fields: [
            ...fileFields(shown, { message: args.message }),
            { label: "Undo", value: "no; deleting a file cannot be undone here" },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(FileSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        if ((await branchOrNull(access, owner, repo, shown.branch, run.signal)) === null) {
          return {
            proceed: false as const,
            reason: "the branch is gone since it was shown for approval",
          }
        }
        const file = await fileOrNull(access, owner, repo, shown.path, shown.branch, run.signal)
        return file !== null && file.sha === shown.sha
          ? { proceed: true }
          : {
              proceed: false as const,
              reason: "the file changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const path = checkedPath(args.path, false)
        const branch = branchName(args.branch)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const snapshot = approvedSnapshot(FileSnapshotSchema, run)
        let sha = snapshot?.sha ?? null
        if (snapshot === undefined) {
          const file = await fileOrNull(access, owner, repo, path, branch, run.signal)
          if (file === null) throw new Error(`the file ${path} does not exist on ${branch}`)
          sha = file.sha
        }
        if (sha === null) throw new Error("the snapshot has no file SHA")
        const result = await access.client.deleteFile(
          owner,
          repo,
          path,
          { message: args.message, branch, sha },
          run.signal,
        )
        return {
          text: `Deleted ${path} on ${branch} in commit ${result.commit.sha}.`,
          data: {
            path,
            commit: {
              sha: result.commit.sha,
              ...(result.commit.htmlUrl === undefined ? {} : { htmlUrl: result.commit.htmlUrl }),
            },
          },
        }
      },
    }),
    tool({
      name: "create_release",
      description: `Create a GitHub release. Asks you first. If the tag does not exist, GitHub creates it at the target. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        tag: { type: "string", required: true, description: "The release tag." },
        target: {
          type: "string",
          description: "The branch, tag or commit SHA for the tag; default the default branch.",
        },
        name: { type: "string", description: "The release name." },
        body: { type: "string", description: "The release notes in Markdown." },
        draft: { type: "boolean", description: "Keep the release as a draft." },
        prerelease: { type: "boolean", description: "Mark it as a prerelease." },
        generate_release_notes: {
          type: "boolean",
          description: "Let GitHub generate the release notes.",
        },
        make_latest: {
          type: "string",
          enum: ["true", "false", "legacy"],
          description: "Whether to mark this release as latest.",
        },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const tag = refName(args.tag)
        const target = args.target === undefined ? undefined : refName(args.target)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if ((await releaseOrNull(access, owner, repo, tag, run.signal)) !== null) {
          throw new Error(`a release for ${tag} already exists`)
        }
        const targetRef = target ?? repository.default_branch
        const targetSha = await access.client.branchSha(owner, repo, targetRef, run.signal)
        return {
          repository: repoFactsOf(repository),
          tag,
          target: targetRef,
          targetSha,
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(ReleaseSnapshotSchema, snapshot)
        return {
          title: "Create this GitHub release?",
          fields: [
            ...repoPreviewFields(shown.repository),
            { label: "Tag", value: shown.tag },
            { label: "Target", value: `${shown.target} (${shown.targetSha})` },
            ...(args.name === undefined ? [] : [{ label: "Name", value: args.name }]),
            { label: "Draft", value: args.draft === true ? "yes" : "no" },
            { label: "Prerelease", value: args.prerelease === true ? "yes" : "no" },
            ...(args.generate_release_notes === true
              ? [{ label: "Generated notes", value: "yes" }]
              : []),
            ...(args.make_latest === undefined
              ? []
              : [{ label: "Latest", value: args.make_latest }]),
            { label: "Notifications", value: NOTIFY },
          ],
          ...(args.body === undefined ? {} : { body: args.body }),
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(ReleaseSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        if ((await releaseOrNull(access, owner, repo, shown.tag, run.signal)) !== null) {
          return {
            proceed: false as const,
            reason: "a release for this tag was created by someone else since it was shown",
          }
        }
        const targetSha = await access.client.branchSha(owner, repo, shown.target, run.signal)
        return targetSha === shown.targetSha
          ? { proceed: true }
          : {
              proceed: false as const,
              reason: "the target of the release moved since it was shown for approval",
            }
      },
      async execute(args, run) {
        const tag = refName(args.tag)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const snapshot = approvedSnapshot(ReleaseSnapshotSchema, run)
        const release = await access.client.createRelease(
          owner,
          repo,
          {
            tag,
            ...(snapshot === undefined
              ? args.target === undefined
                ? {}
                : { target: refName(args.target) }
              : { target: snapshot.target }),
            ...(args.name === undefined ? {} : { name: args.name }),
            ...(args.body === undefined ? {} : { body: args.body }),
            ...(args.draft === undefined ? {} : { draft: args.draft }),
            ...(args.prerelease === undefined ? {} : { prerelease: args.prerelease }),
            ...(args.generate_release_notes === undefined
              ? {}
              : { generateNotes: args.generate_release_notes }),
            ...(args.make_latest === undefined ? {} : { makeLatest: args.make_latest }),
          },
          run.signal,
        )
        recordOwn(
          context,
          run,
          { repository: args.repository, kind: "release", id: String(release.id) },
          release.published_at ?? release.created_at,
        )
        return {
          text: `Created release ${release.tag_name}: ${release.html_url}`,
          data: { release: releaseData(release) },
        }
      },
    }),
  ]
}
