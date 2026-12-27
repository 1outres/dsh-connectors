import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import { accessOf, type GitHubAccess } from "../access"
import type { GitHubPull } from "../github/answers"
import { pullData, reviewData } from "../model/present"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import { bodyPreview, branchName, changeFields, positive } from "../model/text"
import {
  branchOrNull,
  NOTIFY,
  numberParameter,
  RepoFactsSchema,
  recordOwn,
  repoArgs,
  repoFactsOf,
  repoPreviewFields,
  repositoryParameter,
  sameAudience,
  type ToolContext,
  threadOf,
  tool,
} from "./kit"

const PullFactsSchema = z
  .object({
    number: z.number().int(),
    title: z.string(),
    state: z.string(),
    draft: z.boolean(),
    merged: z.boolean(),
    mergeable: z.boolean().nullable(),
    mergeableState: z.string().nullable(),
    headRef: z.string(),
    headSha: z.string(),
    baseRef: z.string(),
    baseSha: z.string(),
    bodyDigest: z.string(),
    labels: z.array(z.string()),
    assignees: z.array(z.string()),
    author: z.string().nullable(),
    htmlUrl: z.string(),
  })
  .strip()

type PullFacts = z.infer<typeof PullFactsSchema>

const PullSnapshotSchema = z
  .object({
    repository: RepoFactsSchema,
    pull: PullFactsSchema,
  })
  .strip()

const CreatePullSchema = z
  .object({
    repository: RepoFactsSchema,
    head: z.string(),
    base: z.string(),
    headSha: z.string(),
    baseSha: z.string(),
  })
  .strip()

function pullFactsOf(pull: GitHubPull, digest: (value: string) => string): PullFacts {
  return {
    number: pull.number,
    title: pull.title,
    state: pull.state,
    draft: pull.draft ?? false,
    merged: pull.merged ?? false,
    mergeable: pull.mergeable ?? null,
    mergeableState: pull.mergeable_state ?? null,
    headRef: pull.head.ref,
    headSha: pull.head.sha,
    baseRef: pull.base.ref,
    baseSha: pull.base.sha,
    bodyDigest: digest(pull.body ?? ""),
    labels: (pull.labels ?? []).map((label) => label.name),
    assignees: (pull.assignees ?? []).map((user) => user.login),
    author: pull.user?.login ?? null,
    htmlUrl: pull.html_url,
  }
}

function updateChanges(
  args: { readonly title?: string; readonly base?: string; readonly state?: string },
  facts: PullFacts,
) {
  const changes: { readonly label: string; readonly now: string; readonly next: string }[] = []
  if (args.title !== undefined && args.title !== facts.title) {
    changes.push({ label: "Title", now: facts.title, next: args.title })
  }
  if (args.base !== undefined && args.base !== facts.baseRef) {
    changes.push({ label: "Base", now: facts.baseRef, next: args.base })
  }
  if (args.state !== undefined && args.state !== facts.state) {
    changes.push({ label: "State", now: facts.state, next: args.state })
  }
  return changes
}

function pullFactsFields(pull: PullFacts) {
  return [
    { label: "Pull request", value: `#${pull.number} ${oneLine(pull.title)}` },
    ...(pull.labels.length === 0 ? [] : [{ label: "Labels", value: pull.labels.join(", ") }]),
    ...(pull.assignees.length === 0
      ? []
      : [{ label: "Assignees", value: pull.assignees.join(", ") }]),
  ]
}

function checkedEvent(event: string): "comment" | "approve" | "request_changes" {
  if (event === "comment" || event === "approve" || event === "request_changes") return event
  throw new Error("event must be comment, approve or request_changes")
}

function reviewCommentProblem(comment: {
  readonly path: string
  readonly line: number
  readonly body: string
}): void {
  if (comment.path.trim() === "") throw new Error("each review comment needs a path")
  positive(comment.line, "line")
  if (comment.body.trim() === "") throw new Error("each review comment needs a body")
}

function reviewCommentText(comment: {
  readonly path: string
  readonly line: number
  readonly body: string
}): string {
  return `${comment.path}:${comment.line} ${bodyPreview(comment.body, 120)}`
}

export function pullTools(context: ToolContext): ConnectorTool<GitHubAccess, undefined>[] {
  return [
    tool({
      name: "create_pull_request",
      description: `Create a pull request from a branch in the same repository. Asks you first. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        title: { type: "string", required: true, description: "The pull request title." },
        head: {
          type: "string",
          required: true,
          description: "The branch with the changes, in the same repository.",
        },
        base: { type: "string", required: true, description: "The branch to merge into." },
        body: { type: "string", description: "The pull request body in Markdown." },
        draft: { type: "boolean", description: "Create the pull request as a draft." },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        if (args.title.trim() === "") throw new Error("title must not be blank")
        const headName = branchName(args.head)
        const baseName = branchName(args.base)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const head = await branchOrNull(access, owner, repo, headName, run.signal)
        if (head === null)
          throw new Error(`the head branch ${headName} does not exist in this repository`)
        const base = await branchOrNull(access, owner, repo, baseName, run.signal)
        if (base === null)
          throw new Error(`the base branch ${baseName} does not exist in this repository`)
        return {
          repository: repoFactsOf(repository),
          head: headName,
          base: baseName,
          headSha: head.commit.sha,
          baseSha: base.commit.sha,
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(CreatePullSchema, snapshot)
        return {
          title: "Create a GitHub pull request?",
          fields: [
            ...repoPreviewFields(shown.repository),
            { label: "Head", value: `${shown.head} (${shown.headSha})` },
            { label: "Base", value: `${shown.base} (${shown.baseSha})` },
            { label: "Title", value: oneLine(args.title) },
            { label: "Draft", value: args.draft === true ? "yes" : "no" },
            { label: "Notifications", value: NOTIFY },
          ],
          ...(args.body === undefined ? {} : { body: args.body }),
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(CreatePullSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        const head = await branchOrNull(access, owner, repo, shown.head, run.signal)
        const base = await branchOrNull(access, owner, repo, shown.base, run.signal)
        if (head === null || base === null) {
          return {
            proceed: false as const,
            reason: "the head or base branch is gone since it was shown for approval",
          }
        }
        return head.commit.sha === shown.headSha && base.commit.sha === shown.baseSha
          ? { proceed: true }
          : {
              proceed: false as const,
              reason: "the head or base branch moved since it was shown for approval",
            }
      },
      async execute(args, run) {
        if (args.title.trim() === "") throw new Error("title must not be blank")
        const { owner, repo } = repoArgs(args.repository)
        const pull = await accessOf(run).client.createPullRequest(
          owner,
          repo,
          {
            title: args.title,
            head: branchName(args.head),
            base: branchName(args.base),
            ...(args.body === undefined ? {} : { body: args.body }),
            ...(args.draft === undefined ? {} : { draft: args.draft }),
          },
          run.signal,
        )
        recordOwn(context, run, threadOf(args.repository, pull.number), pull.updated_at)
        return {
          text: `Created pull request #${pull.number} ${oneLine(pull.title)}: ${pull.html_url}`,
          data: { pull: pullData(pull) },
        }
      },
    }),
    tool({
      name: "update_pull_request",
      description: `Change a GitHub pull request's title, body, base or state. Close and reopen it here. Asks you first; it refuses if those fields changed since they were shown. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        title: { type: "string", description: "A new title." },
        body: { type: "string", description: "New Markdown text for the pull request." },
        base: { type: "string", description: "A new base branch." },
        state: { type: "string", enum: ["open", "closed"], description: "Close or reopen it." },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        if (
          args.title === undefined &&
          args.body === undefined &&
          args.base === undefined &&
          args.state === undefined
        ) {
          throw new Error("give at least one of title, body, base or state")
        }
        if (args.title !== undefined && args.title.trim() === "")
          throw new Error("title must not be blank")
        if (args.base !== undefined) branchName(args.base)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const pull = await access.client.pullRequest(
          owner,
          repo,
          positive(args.number, "number"),
          run.signal,
        )
        return {
          repository: repoFactsOf(repository),
          pull: pullFactsOf(pull, context.digest),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(PullSnapshotSchema, snapshot)
        return {
          title: "Change this GitHub pull request?",
          fields: [
            ...pullFactsFields(shown.pull),
            ...repoPreviewFields(shown.repository),
            ...changeFields(updateChanges(args, shown.pull)),
            ...(args.body === undefined
              ? []
              : [{ label: "Body", value: "replaced; the new text is below the fields" }]),
            { label: "Notifications", value: NOTIFY },
          ],
          ...(args.body === undefined ? {} : { body: args.body }),
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(PullSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        const pull = await access.client.pullRequest(
          owner,
          repo,
          positive(args.number, "number"),
          run.signal,
        )
        const facts = pullFactsOf(pull, context.digest)
        return facts.title === shown.pull.title &&
          facts.bodyDigest === shown.pull.bodyDigest &&
          facts.state === shown.pull.state &&
          facts.baseRef === shown.pull.baseRef
          ? { proceed: true }
          : {
              proceed: false as const,
              reason: "the pull request changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const number = positive(args.number, "number")
        const pull = await accessOf(run).client.updatePullRequest(
          owner,
          repo,
          number,
          {
            ...(args.title === undefined ? {} : { title: args.title }),
            ...(args.body === undefined ? {} : { body: args.body }),
            ...(args.base === undefined ? {} : { base: branchName(args.base) }),
            ...(args.state === undefined ? {} : { state: args.state }),
          },
          run.signal,
        )
        recordOwn(context, run, threadOf(args.repository, pull.number), pull.updated_at)
        return {
          text: `Changed pull request #${pull.number} ${oneLine(pull.title)}: ${pull.html_url}`,
          data: { pull: pullData(pull) },
        }
      },
    }),
    tool({
      name: "create_review",
      description: `Review a GitHub pull request: comment, approve or request changes, with optional line comments. Asks you first. Inline comments use line numbers in the new file and the side of the diff. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        event: {
          type: "string",
          required: true,
          enum: ["comment", "approve", "request_changes"],
          description: "What review to send.",
        },
        body: { type: "string", description: "The review body in Markdown." },
        comments: {
          type: "array",
          description: "Line comments to send with the review.",
          items: {
            type: "object",
            properties: {
              path: { type: "string", required: true, description: "The file path." },
              line: { type: "integer", required: true, description: "The line in the file." },
              side: {
                type: "string",
                enum: ["LEFT", "RIGHT"],
                description: "Which side of the diff the line is on.",
              },
              start_line: {
                type: "integer",
                description: "The first line of a multi-line comment.",
              },
              start_side: {
                type: "string",
                enum: ["LEFT", "RIGHT"],
                description: "Which side the first line is on.",
              },
              body: { type: "string", required: true, description: "The comment text." },
            },
            additionalProperties: false,
          },
        },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const event = checkedEvent(args.event)
        const comments = args.comments ?? []
        for (const comment of comments) reviewCommentProblem(comment)
        if (
          event !== "approve" &&
          (args.body === undefined || args.body.trim() === "") &&
          comments.length === 0
        ) {
          throw new Error("a comment or request_changes review needs a body or a line comment")
        }
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const pull = await access.client.pullRequest(
          owner,
          repo,
          positive(args.number, "number"),
          run.signal,
        )
        if (pull.state !== "open" || pull.merged === true) {
          throw new Error("this pull request is closed; only an open pull request can be reviewed")
        }
        return {
          repository: repoFactsOf(repository),
          pull: pullFactsOf(pull, context.digest),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(PullSnapshotSchema, snapshot)
        return {
          title: "Review this GitHub pull request?",
          fields: [
            ...pullFactsFields(shown.pull),
            ...repoPreviewFields(shown.repository),
            { label: "Review", value: checkedEvent(args.event) },
            { label: "Commit", value: shown.pull.headSha },
            ...(args.comments === undefined || args.comments.length === 0
              ? []
              : [
                  {
                    label: "Inline comments",
                    value: args.comments.map(reviewCommentText).join("; "),
                  },
                ]),
            { label: "Notifications", value: NOTIFY },
          ],
          ...(args.body === undefined ? {} : { body: args.body }),
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(PullSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        const pull = await access.client.pullRequest(
          owner,
          repo,
          positive(args.number, "number"),
          run.signal,
        )
        const facts = pullFactsOf(pull, context.digest)
        if (facts.state !== "open" || facts.merged) {
          return {
            proceed: false as const,
            reason: "the pull request is no longer open since it was shown for approval",
          }
        }
        return facts.headSha === shown.pull.headSha
          ? { proceed: true }
          : {
              proceed: false as const,
              reason:
                "the pull request head changed since it was shown for approval; read the files again",
            }
      },
      async execute(args, run) {
        const event = checkedEvent(args.event)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const number = positive(args.number, "number")
        const snapshot = approvedSnapshot(PullSnapshotSchema, run)
        const pull =
          snapshot?.pull ??
          pullFactsOf(
            await access.client.pullRequest(owner, repo, number, run.signal),
            context.digest,
          )
        const review = await access.client.createReview(
          owner,
          repo,
          number,
          {
            event,
            ...(args.body === undefined ? {} : { body: args.body }),
            commitId: pull.headSha,
            ...(args.comments === undefined
              ? {}
              : {
                  comments: args.comments.map((comment) => ({
                    path: comment.path,
                    line: comment.line,
                    body: comment.body,
                    ...(comment.side === undefined ? {} : { side: comment.side }),
                    ...(comment.start_line === undefined ? {} : { startLine: comment.start_line }),
                    ...(comment.start_side === undefined ? {} : { startSide: comment.start_side }),
                  })),
                }),
          },
          run.signal,
        )
        if (review.submitted_at !== null && review.submitted_at !== undefined) {
          recordOwn(context, run, threadOf(args.repository, number), review.submitted_at)
        }
        return {
          text: `Reviewed pull request #${number}: ${review.state} · ${review.html_url}`,
          data: { review: reviewData(review) },
        }
      },
    }),
    tool({
      name: "merge_pull_request",
      description: `Merge a GitHub pull request. Asks you first; it refuses if the head or base changed since they were shown. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        merge_method: {
          type: "string",
          enum: ["merge", "squash", "rebase"],
          description: "How to merge; default merge.",
        },
        commit_title: { type: "string", description: "The title of the merge commit." },
        commit_message: { type: "string", description: "The message of the merge commit." },
      },
      permission: { default: "ask" },
      exclusive: "merge",
      snapshot: async (args, run) => {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const pull = await access.client.pullRequest(
          owner,
          repo,
          positive(args.number, "number"),
          run.signal,
        )
        if (pull.state !== "open" || pull.merged === true) {
          throw new Error("this pull request is closed; only an open pull request can be merged")
        }
        if (pull.draft === true)
          throw new Error("this pull request is a draft; it cannot be merged")
        if (pull.mergeable === false)
          throw new Error("GitHub says this pull request cannot be merged")
        return {
          repository: repoFactsOf(repository),
          pull: pullFactsOf(pull, context.digest),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(PullSnapshotSchema, snapshot)
        return {
          title: "Merge this GitHub pull request?",
          fields: [
            ...pullFactsFields(shown.pull),
            ...repoPreviewFields(shown.repository),
            { label: "Head", value: `${shown.pull.headRef} (${shown.pull.headSha})` },
            { label: "Base", value: `${shown.pull.baseRef} (${shown.pull.baseSha})` },
            { label: "Method", value: args.merge_method ?? "merge" },
            ...(args.commit_title === undefined
              ? []
              : [{ label: "Commit title", value: args.commit_title }]),
            ...(args.commit_message === undefined
              ? []
              : [{ label: "Commit message", value: oneLine(args.commit_message) }]),
            { label: "Notifications", value: NOTIFY },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(PullSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        const pull = await access.client.pullRequest(
          owner,
          repo,
          positive(args.number, "number"),
          run.signal,
        )
        const facts = pullFactsOf(pull, context.digest)
        if (facts.state !== "open" || facts.merged || facts.draft) {
          return {
            proceed: false as const,
            reason: "the pull request is no longer open and ready since it was shown for approval",
          }
        }
        return facts.headSha === shown.pull.headSha && facts.baseSha === shown.pull.baseSha
          ? { proceed: true }
          : {
              proceed: false as const,
              reason:
                "the head or base changed since it was shown for approval; check the diff again",
            }
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const number = positive(args.number, "number")
        const snapshot = approvedSnapshot(PullSnapshotSchema, run)
        const pull =
          snapshot?.pull ??
          pullFactsOf(
            await access.client.pullRequest(owner, repo, number, run.signal),
            context.digest,
          )
        const result = await access.client.mergePullRequest(
          owner,
          repo,
          number,
          {
            sha: pull.headSha,
            ...(args.merge_method === undefined ? {} : { mergeMethod: args.merge_method }),
            ...(args.commit_title === undefined ? {} : { commitTitle: args.commit_title }),
            ...(args.commit_message === undefined ? {} : { commitMessage: args.commit_message }),
          },
          run.signal,
        )
        return {
          text: `Merged pull request #${number}: ${result.sha}`,
          data: { merge: { sha: result.sha, merged: result.merged, message: result.message } },
        }
      },
    }),
  ]
}
