import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { oneLine } from "../../../mail/library"
import type {
  GitHubBranch,
  GitHubCommit,
  GitHubCommitListItem,
  GitHubContentsEntry,
  GitHubIssue,
  GitHubIssueComment,
  GitHubNotification,
  GitHubPull,
  GitHubPullFile,
  GitHubRelease,
  GitHubRepository,
  GitHubReview,
  GitHubReviewComment,
  GitHubWorkflowJob,
  GitHubWorkflowRun,
} from "../github/answers"
import { lineOf } from "./text"

type JsonObject = { readonly [key: string]: ConnectorJson }

const labelsOf = (labels: readonly { readonly name: string }[] | undefined): string[] =>
  (labels ?? []).map((label) => label.name)

const loginsOf = (users: readonly { readonly login: string }[] | undefined): string[] =>
  (users ?? []).map((user) => user.login)

const userOf = (user: { readonly login: string } | undefined): JsonObject | null =>
  user === undefined ? null : { login: user.login }

const milestoneOf = (
  milestone:
    | { readonly number: number; readonly title: string; readonly state?: string }
    | null
    | undefined,
): JsonObject | null =>
  milestone === null || milestone === undefined
    ? null
    : {
        number: milestone.number,
        title: milestone.title,
        ...(milestone.state === undefined ? {} : { state: milestone.state }),
      }

export function repoData(repo: GitHubRepository): JsonObject {
  return {
    id: repo.id,
    name: repo.name,
    fullName: repo.full_name,
    owner: repo.owner.login,
    private: repo.private,
    visibility: repo.visibility ?? (repo.private ? "private" : "public"),
    defaultBranch: repo.default_branch,
    archived: repo.archived,
    description: repo.description ?? null,
    topics: repo.topics ?? [],
    htmlUrl: repo.html_url,
    pushedAt: repo.pushed_at ?? null,
  }
}

export function repoLine(repo: GitHubRepository): string {
  return lineOf([
    repo.full_name,
    repo.private ? "private" : "public",
    repo.archived ? "archived" : false,
    repo.description === null || repo.description === undefined ? false : oneLine(repo.description),
    repo.html_url,
  ])
}

export function issueData(issue: GitHubIssue): JsonObject {
  return {
    id: issue.id,
    number: issue.number,
    title: issue.title,
    state: issue.state,
    stateReason: issue.state_reason ?? null,
    locked: issue.locked ?? false,
    labels: labelsOf(issue.labels),
    assignees: loginsOf(issue.assignees),
    author: userOf(issue.user),
    milestone: milestoneOf(issue.milestone),
    comments: issue.comments ?? 0,
    createdAt: issue.created_at,
    updatedAt: issue.updated_at,
    closedAt: issue.closed_at ?? null,
    htmlUrl: issue.html_url,
    pullRequest: issue.pull_request !== undefined,
  }
}

export function issueLine(issue: GitHubIssue): string {
  return lineOf([
    `#${issue.number}`,
    oneLine(issue.title),
    issue.pull_request === undefined ? issue.state : `${issue.state} (pull request)`,
    labelsOf(issue.labels).length === 0 ? false : `labels ${labelsOf(issue.labels).join(", ")}`,
    loginsOf(issue.assignees).length === 0
      ? false
      : `assigned to ${loginsOf(issue.assignees).join(", ")}`,
    `updated ${issue.updated_at}`,
    issue.html_url,
  ])
}

export function commentData(comment: GitHubIssueComment): JsonObject {
  return {
    id: comment.id,
    body: comment.body,
    author: userOf(comment.user),
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    htmlUrl: comment.html_url,
  }
}

export function commentLine(comment: GitHubIssueComment): string {
  return lineOf([
    `#${comment.id}`,
    `by ${comment.user?.login ?? "unknown"}`,
    `at ${comment.created_at}`,
    oneLine(comment.body),
    comment.html_url,
  ])
}

export function pullData(pull: GitHubPull): JsonObject {
  return {
    id: pull.id,
    number: pull.number,
    title: pull.title,
    state: pull.state,
    draft: pull.draft ?? false,
    merged: pull.merged ?? false,
    mergeable: pull.mergeable ?? null,
    mergeableState: pull.mergeable_state ?? null,
    labels: labelsOf(pull.labels),
    assignees: loginsOf(pull.assignees),
    author: userOf(pull.user),
    head: { ref: pull.head.ref, sha: pull.head.sha },
    base: { ref: pull.base.ref, sha: pull.base.sha },
    changedFiles: pull.changed_files ?? null,
    additions: pull.additions ?? null,
    deletions: pull.deletions ?? null,
    commits: pull.commits ?? null,
    createdAt: pull.created_at,
    updatedAt: pull.updated_at,
    closedAt: pull.closed_at ?? null,
    mergedAt: pull.merged_at ?? null,
    htmlUrl: pull.html_url,
  }
}

export function pullLine(pull: GitHubPull): string {
  return lineOf([
    `#${pull.number}`,
    oneLine(pull.title),
    pull.state,
    pull.draft === true ? "draft" : false,
    pull.merged === true ? "merged" : false,
    `${pull.head.ref} → ${pull.base.ref}`,
    pull.user === undefined ? false : `by ${pull.user.login}`,
    `updated ${pull.updated_at}`,
    pull.html_url,
  ])
}

export function pullFileData(file: GitHubPullFile): JsonObject {
  return {
    filename: file.filename,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    changes: file.changes,
    patch: file.patch ?? null,
    previousFilename: file.previous_filename ?? null,
  }
}

export function pullFileLine(file: GitHubPullFile): string {
  const patch = file.patch === null || file.patch === undefined ? "no patch" : oneLine(file.patch)
  return lineOf([
    `${file.filename} ${file.status} +${file.additions} -${file.deletions}`,
    patch === "no patch" ? "no patch (binary or too large)" : patch,
  ])
}

export function reviewData(review: GitHubReview): JsonObject {
  return {
    id: review.id,
    state: review.state,
    body: review.body ?? "",
    author: userOf(review.user),
    submittedAt: review.submitted_at ?? null,
    commitId: review.commit_id ?? null,
    htmlUrl: review.html_url,
  }
}

export function reviewLine(review: GitHubReview): string {
  return lineOf([
    `#${review.id}`,
    review.state,
    `by ${review.user?.login ?? "unknown"}`,
    review.submitted_at ?? "",
    oneLine(review.body ?? ""),
    review.html_url,
  ])
}

export function reviewCommentData(comment: GitHubReviewComment): JsonObject {
  return {
    id: comment.id,
    path: comment.path,
    line: comment.line ?? comment.original_line ?? null,
    side: comment.side ?? null,
    startLine: comment.start_line ?? null,
    startSide: comment.start_side ?? null,
    body: comment.body,
    author: userOf(comment.user),
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    inReplyToId: comment.in_reply_to_id ?? null,
    htmlUrl: comment.html_url,
  }
}

export function reviewCommentLine(comment: GitHubReviewComment): string {
  return lineOf([
    `#${comment.id}`,
    `${comment.path}:${comment.line ?? comment.original_line ?? "?"}`,
    `by ${comment.user?.login ?? "unknown"}`,
    oneLine(comment.body),
    comment.html_url,
  ])
}

export function commitData(commit: GitHubCommitListItem): JsonObject {
  return {
    sha: commit.sha,
    message: commit.commit.message,
    authorName: commit.commit.author.name,
    authorEmail: commit.commit.author.email,
    authorLogin: commit.author?.login ?? null,
    date: commit.commit.author.date,
    htmlUrl: commit.html_url,
    parents: (commit.parents ?? []).map((parent) => parent.sha),
  }
}

export function commitLine(commit: GitHubCommitListItem): string {
  return lineOf([
    commit.sha.slice(0, 7),
    oneLine(commit.commit.message.split("\n")[0] ?? ""),
    commit.author?.login ?? commit.commit.author.name,
    commit.commit.author.date,
    commit.html_url,
  ])
}

export function commitFilesData(commit: GitHubCommit): JsonObject {
  return {
    stats: {
      additions: commit.stats.additions,
      deletions: commit.stats.deletions,
      total: commit.stats.total,
    },
    files: (commit.files ?? []).map((file) => ({
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      changes: file.changes,
      patch: file.patch ?? null,
      ...(file.previous_filename === null || file.previous_filename === undefined
        ? {}
        : { previousFilename: file.previous_filename }),
    })),
  }
}

export function contentsEntryData(entry: GitHubContentsEntry): JsonObject {
  return {
    type: entry.type,
    name: entry.name,
    path: entry.path,
    size: entry.size ?? null,
    sha: entry.sha ?? null,
    htmlUrl: entry.html_url ?? null,
  }
}

export function contentsEntryLine(entry: GitHubContentsEntry): string {
  return lineOf([
    entry.type === "dir" ? "dir" : "file",
    entry.name,
    entry.size === undefined ? false : `${entry.size} bytes`,
    entry.path,
  ])
}

export function branchData(branch: GitHubBranch): JsonObject {
  return {
    name: branch.name,
    sha: branch.commit.sha,
    protected: branch.protected ?? false,
  }
}

export function branchLine(branch: GitHubBranch): string {
  return lineOf([
    branch.name,
    branch.commit.sha.slice(0, 7),
    branch.protected === true ? "protected" : false,
  ])
}

export function releaseData(release: GitHubRelease): JsonObject {
  return {
    id: release.id,
    tag: release.tag_name,
    name: release.name ?? null,
    draft: release.draft,
    prerelease: release.prerelease,
    author: userOf(release.author),
    createdAt: release.created_at,
    publishedAt: release.published_at ?? null,
    htmlUrl: release.html_url,
  }
}

export function releaseLine(release: GitHubRelease): string {
  return lineOf([
    release.tag_name,
    release.name === null || release.name === undefined ? false : oneLine(release.name),
    release.draft ? "draft" : false,
    release.prerelease ? "prerelease" : false,
    release.published_at === null || release.published_at === undefined
      ? false
      : `published ${release.published_at}`,
    release.html_url,
  ])
}

export function runData(run: GitHubWorkflowRun): JsonObject {
  return {
    id: run.id,
    name: run.name ?? null,
    workflowId: run.workflow_id ?? null,
    headBranch: run.head_branch ?? null,
    headSha: run.head_sha,
    runNumber: run.run_number ?? null,
    runAttempt: run.run_attempt ?? null,
    event: run.event,
    status: run.status,
    conclusion: run.conclusion ?? null,
    actor: userOf(run.actor),
    createdAt: run.created_at,
    updatedAt: run.updated_at,
    htmlUrl: run.html_url,
  }
}

export function runLine(run: GitHubWorkflowRun): string {
  return lineOf([
    `#${run.id}`,
    run.name ?? "",
    run.status,
    run.conclusion ?? "",
    run.event,
    run.head_branch ?? "",
    run.head_sha.slice(0, 7),
    `updated ${run.updated_at}`,
    run.html_url,
  ])
}

export function jobData(job: GitHubWorkflowJob): JsonObject {
  return {
    id: job.id,
    runId: job.run_id,
    name: job.name,
    status: job.status,
    conclusion: job.conclusion ?? null,
    startedAt: job.started_at ?? null,
    completedAt: job.completed_at ?? null,
    htmlUrl: job.html_url,
    steps: (job.steps ?? []).map((step) => ({
      number: step.number,
      name: step.name,
      status: step.status,
      conclusion: step.conclusion ?? null,
    })),
  }
}

export function jobLine(job: GitHubWorkflowJob): string {
  return lineOf([`#${job.id}`, oneLine(job.name), job.status, job.conclusion ?? "", job.html_url])
}

export function notificationData(notification: GitHubNotification): JsonObject {
  return {
    id: notification.id,
    repository: notification.repository.full_name,
    subject: {
      type: notification.subject.type,
      title: notification.subject.title,
      url: notification.subject.url ?? null,
      latestCommentUrl: notification.subject.latest_comment_url ?? null,
    },
    reason: notification.reason,
    unread: notification.unread,
    updatedAt: notification.updated_at,
    lastReadAt: notification.last_read_at ?? null,
  }
}

export function notificationLine(notification: GitHubNotification): string {
  return lineOf([
    notification.unread ? "unread" : "read",
    notification.reason,
    notification.repository.full_name,
    `${notification.subject.type}: ${oneLine(notification.subject.title)}`,
    `updated ${notification.updated_at}`,
  ])
}
