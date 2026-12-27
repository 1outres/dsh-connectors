import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import { accessOf, type GitHubAccess } from "../access"
import type { GitHubIssue, GitHubIssueComment } from "../github/answers"
import { commentData, issueData } from "../model/present"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import { bodyPreview, changeFields } from "../model/text"
import {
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

const IssueFactsSchema = z
  .object({
    number: z.number().int(),
    title: z.string(),
    state: z.string(),
    stateReason: z.string().nullable(),
    bodyDigest: z.string(),
    locked: z.boolean(),
    isPullRequest: z.boolean(),
    labels: z.array(z.string()),
    assignees: z.array(z.string()),
    author: z.string().nullable(),
  })
  .strip()

type IssueFacts = z.infer<typeof IssueFactsSchema>

const CreateIssueSchema = z.object({ repository: RepoFactsSchema }).strip()

const UpdateIssueSchema = z
  .object({
    repository: RepoFactsSchema,
    issue: IssueFactsSchema,
  })
  .strip()

const TargetSchema = z
  .object({
    number: z.number().int(),
    title: z.string(),
    state: z.string(),
    locked: z.boolean(),
    isPullRequest: z.boolean(),
  })
  .strip()

const CreateCommentSchema = z
  .object({
    repository: RepoFactsSchema,
    target: TargetSchema,
  })
  .strip()

const CommentFactsSchema = z
  .object({
    id: z.number().int(),
    issueNumber: z.number().int(),
    bodyDigest: z.string(),
    bodyStart: z.string(),
    author: z.string().nullable(),
    created: z.string(),
    updated: z.string(),
  })
  .strip()

const CommentSnapshotSchema = z
  .object({
    repository: RepoFactsSchema,
    comment: CommentFactsSchema,
  })
  .strip()

function issueFactsOf(issue: GitHubIssue, digest: (value: string) => string): IssueFacts {
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state,
    stateReason: issue.state_reason ?? null,
    bodyDigest: digest(issue.body ?? ""),
    locked: issue.locked ?? false,
    isPullRequest: issue.pull_request !== undefined,
    labels: (issue.labels ?? []).map((label) => label.name),
    assignees: (issue.assignees ?? []).map((user) => user.login),
    author: issue.user?.login ?? null,
  }
}

function targetOf(issue: GitHubIssue): z.infer<typeof TargetSchema> {
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state,
    locked: issue.locked ?? false,
    isPullRequest: issue.pull_request !== undefined,
  }
}

function commentFactsOf(
  comment: GitHubIssueComment,
  digest: (value: string) => string,
): z.infer<typeof CommentFactsSchema> {
  const match = /\/(?:issues|pulls)\/(\d+)$/.exec(comment.issue_url ?? "")
  if (match === null) throw new Error("GitHub did not say which issue this comment is on")
  return {
    id: comment.id,
    issueNumber: Number(match[1]),
    bodyDigest: digest(comment.body),
    bodyStart: bodyPreview(comment.body),
    author: comment.user?.login ?? null,
    created: comment.created_at,
    updated: comment.updated_at,
  }
}

function stateChange(args: { readonly state?: string }, facts: IssueFacts) {
  if (args.state === undefined || args.state === facts.state) return undefined
  return { label: "State", now: facts.state, next: args.state }
}

function reasonChange(
  args: { readonly state_reason?: string },
  facts: IssueFacts,
): { readonly label: string; readonly now: string; readonly next: string } | undefined {
  if (args.state_reason === undefined) return undefined
  const now = facts.stateReason ?? "none"
  if (args.state_reason === now) return undefined
  return { label: "State reason", now, next: args.state_reason }
}

function titleChange(
  args: { readonly title?: string },
  facts: IssueFacts,
): { readonly label: string; readonly now: string; readonly next: string } | undefined {
  if (args.title === undefined) return undefined
  if (args.title === facts.title) return undefined
  return { label: "Title", now: facts.title, next: args.title }
}

function changesOf(
  args: { readonly title?: string; readonly state?: string; readonly state_reason?: string },
  facts: IssueFacts,
) {
  return [titleChange(args, facts), stateChange(args, facts), reasonChange(args, facts)].filter(
    (change): change is { readonly label: string; readonly now: string; readonly next: string } =>
      change !== undefined,
  )
}

function checkStateReason(args: { readonly state?: string; readonly state_reason?: string }): void {
  if (args.state_reason === undefined) return
  if (args.state === undefined) throw new Error("state_reason is only used with state")
  if (args.state === "closed" && args.state_reason === "reopened") {
    throw new Error("state_reason reopened is only used when the issue is opened")
  }
  if (args.state === "open" && args.state_reason !== "reopened") {
    throw new Error("state_reason completed or not_planned is only used when the issue is closed")
  }
}

function commentFields(
  facts: z.infer<typeof CommentFactsSchema>,
  args: { readonly body?: string },
) {
  return [
    { label: "Target", value: `#${facts.issueNumber}` },
    ...(facts.author === null ? [] : [{ label: "Author", value: facts.author }]),
    { label: "Current", value: facts.bodyStart === "" ? "(empty)" : facts.bodyStart },
    ...(args.body === undefined ? [] : [{ label: "New", value: "shown below the fields" }]),
  ]
}

function isPullRequest(issue: GitHubIssue): boolean {
  return issue.pull_request !== undefined
}

function refusedReason(reason: string) {
  return { proceed: false as const, reason }
}

export function issueTools(context: ToolContext): ConnectorTool<GitHubAccess, undefined>[] {
  return [
    tool({
      name: "create_issue",
      description: `Create an issue in a GitHub repository. Asks you first. ${NOTIFY} Use Markdown for the body.`,
      parameters: {
        repository: repositoryParameter,
        title: { type: "string", required: true, description: "The issue title." },
        body: { type: "string", description: "The issue body in Markdown." },
        labels: { type: "array", items: { type: "string" }, description: "Labels to add." },
        assignees: {
          type: "array",
          items: { type: "string" },
          description: "Logins to assign.",
        },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        if (args.title.trim() === "") throw new Error("title must not be blank")
        const { owner, repo } = repoArgs(args.repository)
        const repository = await accessOf(run).client.repository(owner, repo, run.signal)
        return { repository: repoFactsOf(repository) }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(CreateIssueSchema, snapshot)
        return {
          title: "Create a GitHub issue?",
          fields: [
            ...repoPreviewFields(shown.repository),
            { label: "Title", value: oneLine(args.title) },
            ...(args.labels === undefined || args.labels.length === 0
              ? []
              : [{ label: "Labels", value: args.labels.join(", ") }]),
            ...(args.assignees === undefined || args.assignees.length === 0
              ? []
              : [{ label: "Assignees", value: args.assignees.join(", ") }]),
            { label: "Notifications", value: NOTIFY },
          ],
          ...(args.body === undefined ? {} : { body: args.body }),
        }
      },
      async recheck(_args, run) {
        const shown = shownSnapshot(CreateIssueSchema, run)
        const { owner, repo } = repoArgs(_args.repository)
        const repository = await accessOf(run).client.repository(owner, repo, run.signal)
        return sameAudience(shown.repository, repoFactsOf(repository))
          ? { proceed: true }
          : refusedReason("who can see this repository changed since it was shown for approval")
      },
      async execute(args, run) {
        if (args.title.trim() === "") throw new Error("title must not be blank")
        const { owner, repo } = repoArgs(args.repository)
        const issue = await accessOf(run).client.createIssue(
          owner,
          repo,
          {
            title: args.title,
            ...(args.body === undefined ? {} : { body: args.body }),
            ...(args.labels === undefined ? {} : { labels: args.labels }),
            ...(args.assignees === undefined ? {} : { assignees: args.assignees }),
          },
          run.signal,
        )
        recordOwn(context, run, threadOf(args.repository, issue.number), issue.updated_at)
        return {
          text: `Created issue #${issue.number} ${oneLine(issue.title)}: ${issue.html_url}`,
          data: { issue: issueData(issue) },
        }
      },
    }),
    tool({
      name: "update_issue",
      description: `Change a GitHub issue's title, body or state. Close and reopen it here. Asks you first; it refuses if the fields changed since they were shown. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        title: { type: "string", description: "A new title." },
        body: { type: "string", description: "New Markdown text for the issue." },
        state: {
          type: "string",
          enum: ["open", "closed"],
          description: "Close or reopen the issue.",
        },
        state_reason: {
          type: "string",
          enum: ["completed", "not_planned", "reopened"],
          description: "Why the issue is closed or reopened.",
        },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        if (
          args.title === undefined &&
          args.body === undefined &&
          args.state === undefined &&
          args.state_reason === undefined
        ) {
          throw new Error("give at least one of title, body, state or state_reason")
        }
        if (args.title !== undefined && args.title.trim() === "")
          throw new Error("title must not be blank")
        checkStateReason(args)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const issue = await access.client.issue(
          owner,
          repo,
          positiveNumber(args.number),
          run.signal,
        )
        if (isPullRequest(issue)) {
          throw new Error("this is a pull request; use github_update_pull_request")
        }
        return {
          repository: repoFactsOf(repository),
          issue: issueFactsOf(issue, context.digest),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(UpdateIssueSchema, snapshot)
        return {
          title: "Change this GitHub issue?",
          fields: [
            { label: "Issue", value: `#${shown.issue.number} ${oneLine(shown.issue.title)}` },
            ...repoPreviewFields(shown.repository),
            ...(shown.issue.labels.length === 0
              ? []
              : [{ label: "Labels", value: shown.issue.labels.join(", ") }]),
            ...(shown.issue.assignees.length === 0
              ? []
              : [{ label: "Assignees", value: shown.issue.assignees.join(", ") }]),
            ...changeFields(changesOf(args, shown.issue)),
            ...(args.body === undefined
              ? []
              : [{ label: "Body", value: "replaced; the new text is below the fields" }]),
            { label: "Notifications", value: NOTIFY },
          ],
          ...(args.body === undefined ? {} : { body: args.body }),
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(UpdateIssueSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return refusedReason(
            "who can see this repository changed since it was shown for approval",
          )
        }
        const issue = await access.client.issue(
          owner,
          repo,
          positiveNumber(args.number),
          run.signal,
        )
        if (isPullRequest(issue)) {
          return refusedReason("this became a pull request; use github_update_pull_request")
        }
        const facts = issueFactsOf(issue, context.digest)
        if (
          facts.title !== shown.issue.title ||
          facts.state !== shown.issue.state ||
          facts.stateReason !== shown.issue.stateReason ||
          facts.bodyDigest !== shown.issue.bodyDigest
        ) {
          return refusedReason("the issue changed since it was shown for approval; read it again")
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const number = positiveNumber(args.number)
        const issue = await accessOf(run).client.updateIssue(
          owner,
          repo,
          number,
          {
            ...(args.title === undefined ? {} : { title: args.title }),
            ...(args.body === undefined ? {} : { body: args.body }),
            ...(args.state === undefined ? {} : { state: args.state }),
            ...(args.state_reason === undefined ? {} : { stateReason: args.state_reason }),
          },
          run.signal,
        )
        recordOwn(context, run, threadOf(args.repository, issue.number), issue.updated_at)
        return {
          text: `Changed issue #${issue.number} ${oneLine(issue.title)}: ${issue.html_url}`,
          data: { issue: issueData(issue) },
        }
      },
    }),
    tool({
      name: "set_labels",
      description: `Replace all labels of a GitHub issue or pull request. Give an empty list to remove the labels. Asks you first. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        labels: {
          type: "array",
          required: true,
          items: { type: "string" },
          description: "The complete new list of labels.",
        },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const issue = await access.client.issue(
          owner,
          repo,
          positiveNumber(args.number),
          run.signal,
        )
        return {
          repository: repoFactsOf(repository),
          issue: issueFactsOf(issue, context.digest),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(UpdateIssueSchema, snapshot)
        return {
          title: "Change these labels?",
          fields: [
            { label: "Target", value: `#${shown.issue.number} ${oneLine(shown.issue.title)}` },
            ...repoPreviewFields(shown.repository),
            {
              label: "Labels",
              value: `${shown.issue.labels.length === 0 ? "none" : shown.issue.labels.join(", ")} → ${args.labels.length === 0 ? "none" : args.labels.join(", ")}`,
            },
            { label: "Notifications", value: NOTIFY },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(UpdateIssueSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return refusedReason(
            "who can see this repository changed since it was shown for approval",
          )
        }
        const issue = await access.client.issue(
          owner,
          repo,
          positiveNumber(args.number),
          run.signal,
        )
        const labels = (issue.labels ?? []).map((label) => label.name).sort()
        const same =
          labels.length === shown.issue.labels.length &&
          labels.every((label, index) => label === [...shown.issue.labels].sort()[index])
        return same
          ? { proceed: true }
          : refusedReason("the labels changed since they were shown for approval")
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const issue = await accessOf(run).client.updateIssue(
          owner,
          repo,
          positiveNumber(args.number),
          { labels: args.labels },
          run.signal,
        )
        recordOwn(context, run, threadOf(args.repository, issue.number), issue.updated_at)
        return {
          text: `Set ${args.labels.length} label(s) on #${issue.number}: ${issue.html_url}`,
          data: { issue: issueData(issue) },
        }
      },
    }),
    tool({
      name: "set_assignees",
      description: `Replace all assignees of a GitHub issue or pull request. Give an empty list to remove them. Asks you first. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        assignees: {
          type: "array",
          required: true,
          items: { type: "string" },
          description: "The complete new list of logins.",
        },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const issue = await access.client.issue(
          owner,
          repo,
          positiveNumber(args.number),
          run.signal,
        )
        return {
          repository: repoFactsOf(repository),
          issue: issueFactsOf(issue, context.digest),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(UpdateIssueSchema, snapshot)
        return {
          title: "Change these assignees?",
          fields: [
            { label: "Target", value: `#${shown.issue.number} ${oneLine(shown.issue.title)}` },
            ...repoPreviewFields(shown.repository),
            {
              label: "Assignees",
              value: `${shown.issue.assignees.length === 0 ? "none" : shown.issue.assignees.join(", ")} → ${args.assignees.length === 0 ? "none" : args.assignees.join(", ")}`,
            },
            { label: "Notifications", value: NOTIFY },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(UpdateIssueSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return refusedReason(
            "who can see this repository changed since it was shown for approval",
          )
        }
        const issue = await access.client.issue(
          owner,
          repo,
          positiveNumber(args.number),
          run.signal,
        )
        const assignees = (issue.assignees ?? []).map((user) => user.login).sort()
        const same =
          assignees.length === shown.issue.assignees.length &&
          assignees.every((login, index) => login === [...shown.issue.assignees].sort()[index])
        return same
          ? { proceed: true }
          : refusedReason("the assignees changed since they were shown for approval")
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const issue = await accessOf(run).client.updateIssue(
          owner,
          repo,
          positiveNumber(args.number),
          { assignees: args.assignees },
          run.signal,
        )
        recordOwn(context, run, threadOf(args.repository, issue.number), issue.updated_at)
        return {
          text: `Set ${args.assignees.length} assignee(s) on #${issue.number}: ${issue.html_url}`,
          data: { issue: issueData(issue) },
        }
      },
    }),
    tool({
      name: "create_comment",
      description: `Write a comment on a GitHub issue or pull request. Asks you first. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        body: { type: "string", required: true, description: "The comment text in Markdown." },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        if (args.body.trim() === "") throw new Error("body must not be blank")
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const issue = await access.client.issue(
          owner,
          repo,
          positiveNumber(args.number),
          run.signal,
        )
        return {
          repository: repoFactsOf(repository),
          target: targetOf(issue),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(CreateCommentSchema, snapshot)
        return {
          title: "Write a GitHub comment?",
          fields: [
            { label: "Target", value: `#${shown.target.number} ${oneLine(shown.target.title)}` },
            ...repoPreviewFields(shown.repository),
            { label: "State", value: shown.target.state },
            ...(shown.target.isPullRequest ? [{ label: "Pull request", value: "yes" }] : []),
            ...(shown.target.locked ? [{ label: "Locked", value: "yes" }] : []),
            { label: "Notifications", value: NOTIFY },
          ],
          body: args.body,
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(CreateCommentSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return refusedReason(
            "who can see this repository changed since it was shown for approval",
          )
        }
        const issue = await access.client.issue(
          owner,
          repo,
          positiveNumber(args.number),
          run.signal,
        )
        return (issue.locked ?? false) === shown.target.locked
          ? { proceed: true }
          : refusedReason("the issue was locked or unlocked since it was shown for approval")
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const number = positiveNumber(args.number)
        const comment = await accessOf(run).client.createComment(
          owner,
          repo,
          number,
          args.body,
          run.signal,
        )
        recordOwn(context, run, threadOf(args.repository, number), comment.updated_at)
        return {
          text: `Wrote a comment on #${number}: ${comment.html_url}`,
          data: { comment: commentData(comment) },
        }
      },
    }),
    tool({
      name: "update_comment",
      description: `Change a comment you wrote on a GitHub issue or pull request. Asks you first; it refuses if the comment changed since it was shown. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        comment_id: { type: "integer", required: true, description: "The comment id." },
        body: { type: "string", required: true, description: "The new comment text in Markdown." },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        if (args.body.trim() === "") throw new Error("body must not be blank")
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const comment = await access.client.issueComment(
          owner,
          repo,
          positiveNumber(args.comment_id, "comment_id"),
          run.signal,
        )
        return {
          repository: repoFactsOf(repository),
          comment: commentFactsOf(comment, context.digest),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(CommentSnapshotSchema, snapshot)
        return {
          title: "Change this GitHub comment?",
          fields: [...repoPreviewFields(shown.repository), ...commentFields(shown.comment, args)],
          body: args.body,
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(CommentSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return refusedReason(
            "who can see this repository changed since it was shown for approval",
          )
        }
        const comment = await access.client.issueComment(
          owner,
          repo,
          positiveNumber(args.comment_id, "comment_id"),
          run.signal,
        )
        return commentFactsOf(comment, context.digest).bodyDigest === shown.comment.bodyDigest
          ? { proceed: true }
          : refusedReason("the comment changed since it was shown for approval")
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const id = positiveNumber(args.comment_id, "comment_id")
        const comment = await accessOf(run).client.updateComment(
          owner,
          repo,
          id,
          args.body,
          run.signal,
        )
        const snapshot = approvedSnapshot(CommentSnapshotSchema, run)
        if (snapshot !== undefined) {
          recordOwn(
            context,
            run,
            threadOf(args.repository, snapshot.comment.issueNumber),
            comment.updated_at,
          )
        }
        return {
          text: `Changed comment #${comment.id}: ${comment.html_url}`,
          data: { comment: commentData(comment) },
        }
      },
    }),
    tool({
      name: "delete_comment",
      description: `Delete a comment you wrote on a GitHub issue or pull request. Asks you first. This cannot be undone. ${NOTIFY}`,
      parameters: {
        repository: repositoryParameter,
        comment_id: { type: "integer", required: true, description: "The comment id." },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const comment = await access.client.issueComment(
          owner,
          repo,
          positiveNumber(args.comment_id, "comment_id"),
          run.signal,
        )
        return {
          repository: repoFactsOf(repository),
          comment: commentFactsOf(comment, context.digest),
        }
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(CommentSnapshotSchema, snapshot)
        return {
          title: "Delete this GitHub comment?",
          fields: [
            ...repoPreviewFields(shown.repository),
            ...commentFields(shown.comment, {}),
            { label: "Undo", value: "no; deleting a comment cannot be undone" },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(CommentSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return refusedReason(
            "who can see this repository changed since it was shown for approval",
          )
        }
        const comment = await access.client.issueComment(
          owner,
          repo,
          positiveNumber(args.comment_id, "comment_id"),
          run.signal,
        )
        return commentFactsOf(comment, context.digest).bodyDigest === shown.comment.bodyDigest
          ? { proceed: true }
          : refusedReason("the comment changed since it was shown for approval")
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const id = positiveNumber(args.comment_id, "comment_id")
        await accessOf(run).client.deleteComment(owner, repo, id, run.signal)
        return {
          text: `Deleted comment #${id}.`,
          data: { deleted: true, commentId: id },
        }
      },
    }),
  ]
}

function positiveNumber(value: number, name = "number"): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`)
  }
  return value
}
