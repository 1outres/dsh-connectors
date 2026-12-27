import { createHash } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

export interface FakeGitHubUser {
  readonly id: number
  readonly login: string
  readonly name: string
  readonly email: string | null
}

export interface FakeToken {
  readonly user: FakeGitHubUser
  readonly kind: "classic" | "fine-grained"
  readonly scopes: readonly string[]
}

export interface FakeFile {
  readonly content: Buffer
  readonly sha: string
}

export interface FakeCommitFile {
  readonly filename: string
  readonly status: "added" | "modified" | "removed" | "renamed"
  readonly additions: number
  readonly deletions: number
  readonly changes: number
  readonly patch?: string
  readonly previousFilename?: string
}

export interface FakeCommit {
  readonly sha: string
  readonly message: string
  readonly authorLogin: string
  readonly authorName: string
  readonly authorEmail: string
  readonly date: string
  readonly parents: readonly string[]
  readonly files: readonly FakeCommitFile[]
}

export interface FakeMilestone {
  readonly number: number
  readonly title: string
  readonly state: string
}

export interface FakeIssue {
  readonly number: number
  title: string
  body: string
  state: "open" | "closed"
  stateReason: string | null
  locked: boolean
  labels: string[]
  assignees: string[]
  readonly author: string
  milestone: FakeMilestone | null
  readonly createdAt: string
  updatedAt: string
  closedAt: string | null
}

export interface FakePullFile {
  readonly filename: string
  readonly status: "added" | "modified" | "removed" | "renamed"
  readonly additions: number
  readonly deletions: number
  readonly changes: number
  readonly patch?: string
  readonly previousFilename?: string
  readonly sha?: string
}

export interface FakePull {
  readonly number: number
  title: string
  body: string
  state: "open" | "closed"
  stateReason: string | null
  draft: boolean
  merged: boolean
  mergeable: boolean | null
  mergeableState: string
  headRef: string
  headSha: string
  baseRef: string
  baseSha: string
  labels: string[]
  assignees: string[]
  milestone: FakeMilestone | null
  readonly author: string
  readonly createdAt: string
  updatedAt: string
  closedAt: string | null
  mergedAt: string | null
  mergeCommitSha: string | null
  changedFiles: number
  additions: number
  deletions: number
  commits: number
  files: FakePullFile[]
}

export interface FakeComment {
  readonly id: number
  readonly issueNumber: number
  body: string
  readonly author: string
  readonly createdAt: string
  updatedAt: string
}

export interface FakeReview {
  readonly id: number
  readonly pullNumber: number
  body: string
  readonly state: string
  readonly author: string
  readonly submittedAt: string
  readonly commitId: string
}

export interface FakeReviewComment {
  readonly id: number
  readonly pullNumber: number
  readonly reviewId: number | null
  body: string
  readonly path: string
  readonly line: number | null
  readonly side: string | null
  readonly startLine: number | null
  readonly startSide: string | null
  readonly diffHunk: string
  readonly author: string
  readonly createdAt: string
  updatedAt: string
  readonly inReplyToId: number | null
}

export interface FakeRelease {
  readonly id: number
  readonly tag: string
  readonly target: string
  readonly name: string
  readonly body: string
  readonly draft: boolean
  readonly prerelease: boolean
  readonly author: string
  readonly createdAt: string
  readonly publishedAt: string | null
}

export interface FakeStep {
  readonly name: string
  readonly status: string
  readonly conclusion: string | null
  readonly number: number
  readonly startedAt: string
  readonly completedAt: string
}

export interface FakeJob {
  readonly id: number
  readonly runId: number
  readonly runAttempt: number
  readonly name: string
  readonly status: string
  conclusion: string | null
  readonly startedAt: string
  readonly completedAt: string
  readonly steps: readonly FakeStep[]
  readonly logs: string
}

export interface FakeWorkflowRun {
  readonly id: number
  readonly name: string
  readonly workflowId: number
  readonly workflowFile: string
  headBranch: string
  headSha: string
  readonly runNumber: number
  runAttempt: number
  readonly event: string
  status: string
  conclusion: string | null
  readonly author: string
  readonly createdAt: string
  updatedAt: string
  readonly jobs: FakeJob[]
}

export interface FakeNotification {
  readonly id: string
  readonly repository: string
  readonly subjectTitle: string
  readonly subjectUrl: string | null
  readonly subjectType: string
  readonly latestCommentUrl: string | null
  readonly reason: string
  unread: boolean
  readonly updatedAt: string
  lastReadAt: string | null
  readonly participating: boolean
}

export interface FakeRepo {
  readonly owner: string
  readonly name: string
  private: boolean
  archived: boolean
  defaultBranch: string
  description: string
  topics: string[]
  fork: boolean
  pushedAt: string
  readonly branches: Map<string, string>
  readonly tags: Map<string, string>
  readonly trees: Map<string, Map<string, FakeFile>>
  readonly commits: Map<string, FakeCommit>
  readonly issues: Map<number, FakeIssue>
  readonly pulls: Map<number, FakePull>
  readonly comments: Map<number, FakeComment>
  readonly reviews: Map<number, FakeReview>
  readonly reviewComments: Map<number, FakeReviewComment>
  readonly releases: Map<number, FakeRelease>
  readonly runs: Map<number, FakeWorkflowRun>
  nextNumber: number
  nextCommentId: number
  nextReviewId: number
  nextReviewCommentId: number
  nextReleaseId: number
  nextRunId: number
  nextJobId: number
}

export interface SeenRequest {
  readonly method: string
  readonly path: string
  readonly query: Readonly<Record<string, string>>
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly body: Buffer
}

export interface FakeFailureInput {
  readonly method?: string
  readonly path?: string | RegExp
  readonly status: number
  readonly message?: string
  readonly body?: unknown
  readonly headers?: Readonly<Record<string, string>>
}

interface StoredFailure extends FakeFailureInput {
  readonly path?: string | RegExp
}

export interface FakeRepoInput {
  readonly owner: string
  readonly name: string
  readonly private?: boolean
  readonly archived?: boolean
  readonly defaultBranch?: string
  readonly description?: string
  readonly topics?: readonly string[]
  readonly fork?: boolean
}

export interface FakeIssueInput {
  readonly title: string
  readonly body?: string
  readonly state?: "open" | "closed"
  readonly stateReason?: string | null
  readonly locked?: boolean
  readonly labels?: readonly string[]
  readonly assignees?: readonly string[]
  readonly author?: string
  readonly milestone?: FakeMilestone | null
  readonly createdAt?: string
  readonly updatedAt?: string
}

export interface FakePullInput {
  readonly title: string
  readonly body?: string
  readonly state?: "open" | "closed"
  readonly draft?: boolean
  readonly head: string
  readonly base: string
  readonly labels?: readonly string[]
  readonly assignees?: readonly string[]
  readonly author?: string
  readonly files?: readonly FakePullFile[]
  readonly mergeable?: boolean | null
  readonly createdAt?: string
  readonly updatedAt?: string
}

export interface FakeCommentInput {
  readonly issueNumber: number
  readonly body: string
  readonly author?: string
  readonly createdAt?: string
  readonly updatedAt?: string
}

export interface FakeReviewInput {
  readonly pullNumber: number
  readonly body?: string
  readonly state?: string
  readonly author?: string
  readonly commitId?: string
  readonly submittedAt?: string
}

export interface FakeReviewCommentInput {
  readonly pullNumber: number
  readonly body: string
  readonly path: string
  readonly line?: number | null
  readonly side?: string | null
  readonly startLine?: number | null
  readonly startSide?: string | null
  readonly diffHunk?: string
  readonly author?: string
  readonly reviewId?: number | null
  readonly createdAt?: string
  readonly updatedAt?: string
}

export interface FakeReleaseInput {
  readonly tag: string
  readonly target?: string
  readonly name?: string
  readonly body?: string
  readonly draft?: boolean
  readonly prerelease?: boolean
  readonly author?: string
}

export interface FakeStepInput {
  readonly name: string
  readonly status?: string
  readonly conclusion?: string | null
}

export interface FakeJobInput {
  readonly name: string
  readonly status?: string
  readonly conclusion?: string | null
  readonly logs?: string
  readonly steps?: readonly FakeStepInput[]
}

export interface FakeWorkflowRunInput {
  readonly name?: string
  readonly workflowId?: number
  readonly workflowFile?: string
  readonly headBranch?: string
  readonly headSha?: string
  readonly event?: string
  readonly status?: string
  readonly conclusion?: string | null
  readonly author?: string
  readonly jobs?: readonly FakeJobInput[]
}

export interface FakeNotificationInput {
  readonly repository: string
  readonly reason: string
  readonly subjectTitle: string
  readonly subjectType?: string
  readonly subjectUrl?: string | null
  readonly latestCommentUrl?: string | null
  readonly unread?: boolean
  readonly updatedAt?: string
  readonly lastReadAt?: string | null
  readonly participating?: boolean
}

export const BOT: FakeGitHubUser = {
  id: 101,
  login: "bot",
  name: "Bot User",
  email: "bot@example.com",
}

export const ANN: FakeGitHubUser = {
  id: 102,
  login: "ann",
  name: "Ann Example",
  email: "ann@example.com",
}

export const BOT_CLASSIC = "ghp_test_bot_classic"
export const BOT_FINE = "github_pat_test_bot_fine"
export const BOT_NO_NOTIFY = "ghp_test_bot_no_notify"
export const ANN_CLASSIC = "ghp_test_ann_classic"
export const ANN_FINE = "github_pat_test_ann_fine"

const BASE_TIME = Date.parse("2026-01-01T00:00:00.000Z")

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const asRecord = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})

const stringOf = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback

const booleanOf = (value: unknown, fallback = false): boolean =>
  typeof value === "boolean" ? value : fallback

const integerOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : undefined

const stringListOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []

const nullableStringOf = (value: unknown): string | null =>
  typeof value === "string" ? value : null

const queryInteger = (
  query: Readonly<Record<string, string>>,
  name: string,
  fallback: number,
): number => {
  const raw = query[name]
  if (raw === undefined || !/^\d+$/.test(raw)) return fallback
  return Number(raw)
}

function pathSegments(value: string): string[] {
  if (value === "") return []
  return value.split("/").map((segment) => decodeURIComponent(segment))
}

function compareIso(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function contentOf(input: unknown): Buffer {
  const record = asRecord(input)
  const content = stringOf(record.content)
  return Buffer.from(content, "base64")
}

function base64Of(bytes: Buffer): string {
  return bytes.toString("base64")
}

function makeSha(label: string): string {
  return createHash("sha1").update(label).digest("hex")
}

function pageOf<T>(
  items: readonly T[],
  query: Readonly<Record<string, string>>,
  defaultPerPage: number,
  maximum: number,
): { readonly items: readonly T[]; readonly page: number; readonly hasNext: boolean } {
  const perPage = Math.min(Math.max(queryInteger(query, "per_page", defaultPerPage), 1), maximum)
  const page = Math.max(queryInteger(query, "page", 1), 1)
  const start = (page - 1) * perPage
  return {
    items: items.slice(start, start + perPage),
    page,
    hasNext: start + perPage < items.length,
  }
}

export class FakeGitHub {
  private readonly server = createServer((request, response) => {
    void this.handle(request, response)
  })

  readonly users = new Map<string, FakeGitHubUser>([
    [BOT.login, BOT],
    [ANN.login, ANN],
  ])

  readonly tokens = new Map<string, FakeToken>()

  readonly repos = new Map<string, FakeRepo>()

  readonly calls: SeenRequest[] = []

  readonly failures: StoredFailure[] = []

  readonly notifications: FakeNotification[] = []

  pollInterval = 60

  ignoreIfModifiedSince = false

  url = ""

  private notificationVersion = 0

  private notificationModifiedAt = BASE_TIME

  private nextNotificationId = 1

  private clock = BASE_TIME

  constructor() {
    this.addToken(BOT_CLASSIC, BOT, "classic", ["notifications", "repo"])
    this.addToken(BOT_FINE, BOT, "fine-grained", [])
    this.addToken(BOT_NO_NOTIFY, BOT, "classic", ["read:user"])
    this.addToken(ANN_CLASSIC, ANN, "classic", ["repo"])
    this.addToken(ANN_FINE, ANN, "fine-grained", [])
  }

  async listen(): Promise<void> {
    if (this.url !== "") return
    await new Promise<void>((resolve) => {
      this.server.listen(0, "127.0.0.1", () => resolve())
    })
    const address = this.server.address() as AddressInfo
    this.url = `http://127.0.0.1:${address.port}`
  }

  async close(): Promise<void> {
    if (this.url === "") return
    await new Promise<void>((resolve, reject) => {
      this.server.close((error) => (error === undefined ? resolve() : reject(error)))
    })
    this.url = ""
  }

  addToken(
    token: string,
    user: FakeGitHubUser,
    kind: "classic" | "fine-grained",
    scopes: readonly string[],
  ): void {
    this.users.set(user.login, user)
    this.tokens.set(token, { user, kind, scopes })
  }

  failNext(failure: FakeFailureInput): void {
    this.failures.push(failure)
  }

  nowIso(): string {
    return new Date(this.clock).toISOString()
  }

  tick(): string {
    this.clock += 1000
    return this.nowIso()
  }

  addRepo(input: FakeRepoInput): FakeRepo {
    const owner = input.owner
    const name = input.name
    const full = `${owner}/${name}`
    const defaultBranch = input.defaultBranch ?? "main"
    const createdAt = this.tick()
    const sha = makeSha(`${full}:initial:${createdAt}`)
    const root = new Map<string, FakeFile>()
    const commit: FakeCommit = {
      sha,
      message: "initial",
      authorLogin: this.users.get(owner)?.login ?? owner,
      authorName: this.users.get(owner)?.name ?? owner,
      authorEmail: this.users.get(owner)?.email ?? `${owner}@example.com`,
      date: createdAt,
      parents: [],
      files: [],
    }
    const repo: FakeRepo = {
      owner,
      name,
      private: input.private === true,
      archived: input.archived === true,
      defaultBranch,
      description: input.description ?? "",
      topics: [...(input.topics ?? [])],
      fork: input.fork === true,
      pushedAt: createdAt,
      branches: new Map([[defaultBranch, sha]]),
      tags: new Map(),
      trees: new Map([[sha, root]]),
      commits: new Map([[sha, commit]]),
      issues: new Map(),
      pulls: new Map(),
      comments: new Map(),
      reviews: new Map(),
      reviewComments: new Map(),
      releases: new Map(),
      runs: new Map(),
      nextNumber: 1,
      nextCommentId: 1,
      nextReviewId: 1,
      nextReviewCommentId: 1,
      nextReleaseId: 1,
      nextRunId: 1,
      nextJobId: 1,
    }
    this.repos.set(full, repo)
    return repo
  }

  repo(owner: string, name: string): FakeRepo {
    const repo = this.repos.get(`${owner}/${name}`)
    if (repo === undefined) throw new Error(`no fake repo ${owner}/${name}`)
    return repo
  }

  seedFile(
    repo: FakeRepo,
    branch: string,
    path: string,
    content: string | Buffer,
    author?: FakeGitHubUser,
    message = `update ${path}`,
  ): FakeCommit {
    const bytes = typeof content === "string" ? Buffer.from(content, "utf8") : content
    return this.commitFile(repo, branch, path, bytes, message, author ?? BOT)
  }

  removeFile(repo: FakeRepo, branch: string, path: string, author?: FakeGitHubUser): FakeCommit {
    return this.deleteFile(repo, branch, path, `delete ${path}`, author ?? BOT)
  }

  addBranch(repo: FakeRepo, name: string, from?: string): string {
    const source = from ?? repo.defaultBranch
    const sha = this.resolveRef(repo, source)
    if (sha === undefined) throw new Error(`no fake ref ${source}`)
    const tree = new Map(repo.trees.get(sha) ?? new Map<string, FakeFile>())
    const createdAt = this.tick()
    const commitSha = makeSha(`${repo.owner}/${repo.name}:branch:${name}:${createdAt}`)
    const commit: FakeCommit = {
      sha: commitSha,
      message: `create ${name}`,
      authorLogin: BOT.login,
      authorName: BOT.name,
      authorEmail: BOT.email ?? "",
      date: createdAt,
      parents: [sha],
      files: [],
    }
    repo.commits.set(commitSha, commit)
    repo.trees.set(commitSha, tree)
    repo.branches.set(name, commitSha)
    return commitSha
  }

  addIssue(repo: FakeRepo, input: FakeIssueInput): FakeIssue {
    const number = repo.nextNumber
    repo.nextNumber += 1
    const now = this.tick()
    const issue: FakeIssue = {
      number,
      title: input.title,
      body: input.body ?? "",
      state: input.state ?? "open",
      stateReason: input.stateReason ?? null,
      locked: input.locked ?? false,
      labels: [...(input.labels ?? [])],
      assignees: [...(input.assignees ?? [])],
      author: input.author ?? BOT.login,
      milestone: input.milestone ?? null,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
      closedAt: (input.state ?? "open") === "closed" ? now : null,
    }
    repo.issues.set(number, issue)
    return issue
  }

  addPull(repo: FakeRepo, input: FakePullInput): FakePull {
    const number = repo.nextNumber
    repo.nextNumber += 1
    const now = this.tick()
    const headSha = this.resolveRef(repo, input.head) ?? makeSha(`${input.head}:${now}`)
    const baseSha = this.resolveRef(repo, input.base) ?? makeSha(`${input.base}:${now}`)
    const files = [...(input.files ?? [])]
    const pull: FakePull = {
      number,
      title: input.title,
      body: input.body ?? "",
      state: input.state ?? "open",
      stateReason: null,
      draft: input.draft === true,
      merged: false,
      mergeable: input.mergeable === undefined ? true : input.mergeable,
      mergeableState: input.mergeable === false ? "dirty" : "clean",
      headRef: input.head,
      headSha,
      baseRef: input.base,
      baseSha,
      labels: [...(input.labels ?? [])],
      assignees: [...(input.assignees ?? [])],
      milestone: null,
      author: input.author ?? BOT.login,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
      closedAt: null,
      mergedAt: null,
      mergeCommitSha: null,
      changedFiles: files.length,
      additions: files.reduce((sum, file) => sum + file.additions, 0),
      deletions: files.reduce((sum, file) => sum + file.deletions, 0),
      commits: 1,
      files,
    }
    repo.pulls.set(number, pull)
    return pull
  }

  addComment(repo: FakeRepo, input: FakeCommentInput): FakeComment {
    const now = this.tick()
    const comment: FakeComment = {
      id: repo.nextCommentId,
      issueNumber: input.issueNumber,
      body: input.body,
      author: input.author ?? BOT.login,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
    }
    repo.nextCommentId += 1
    repo.comments.set(comment.id, comment)
    this.touchItem(repo, input.issueNumber, now)
    return comment
  }

  addReview(repo: FakeRepo, input: FakeReviewInput): FakeReview {
    const pull = repo.pulls.get(input.pullNumber)
    if (pull === undefined) throw new Error(`no fake pull ${input.pullNumber}`)
    const review: FakeReview = {
      id: repo.nextReviewId,
      pullNumber: input.pullNumber,
      body: input.body ?? "",
      state: input.state ?? "COMMENTED",
      author: input.author ?? BOT.login,
      submittedAt: input.submittedAt ?? this.tick(),
      commitId: input.commitId ?? pull.headSha,
    }
    repo.nextReviewId += 1
    repo.reviews.set(review.id, review)
    return review
  }

  addReviewComment(repo: FakeRepo, input: FakeReviewCommentInput): FakeReviewComment {
    const now = this.tick()
    const comment: FakeReviewComment = {
      id: repo.nextReviewCommentId,
      pullNumber: input.pullNumber,
      reviewId: input.reviewId ?? null,
      body: input.body,
      path: input.path,
      line: input.line ?? null,
      side: input.side ?? null,
      startLine: input.startLine ?? null,
      startSide: input.startSide ?? null,
      diffHunk: input.diffHunk ?? "",
      author: input.author ?? BOT.login,
      createdAt: input.createdAt ?? now,
      updatedAt: input.updatedAt ?? now,
      inReplyToId: null,
    }
    repo.nextReviewCommentId += 1
    repo.reviewComments.set(comment.id, comment)
    return comment
  }

  addRelease(repo: FakeRepo, input: FakeReleaseInput): FakeRelease {
    const now = this.tick()
    const target = input.target ?? repo.defaultBranch
    const sha = this.resolveRef(repo, target) ?? makeSha(`${target}:${now}`)
    const release: FakeRelease = {
      id: repo.nextReleaseId,
      tag: input.tag,
      target: sha,
      name: input.name ?? input.tag,
      body: input.body ?? "",
      draft: input.draft === true,
      prerelease: input.prerelease === true,
      author: input.author ?? BOT.login,
      createdAt: now,
      publishedAt: input.draft === true ? null : now,
    }
    repo.nextReleaseId += 1
    repo.releases.set(release.id, release)
    if (!repo.tags.has(input.tag)) repo.tags.set(input.tag, sha)
    return release
  }

  addRun(repo: FakeRepo, input: FakeWorkflowRunInput): FakeWorkflowRun {
    const now = this.tick()
    const headSha =
      input.headSha ?? this.resolveRef(repo, input.headBranch ?? repo.defaultBranch) ?? makeSha(now)
    const jobs = (input.jobs ?? []).map((jobInput) => this.jobOf(repo, 0, jobInput, now))
    const run: FakeWorkflowRun = {
      id: repo.nextRunId,
      name: input.name ?? "CI",
      workflowId: input.workflowId ?? 1,
      workflowFile: input.workflowFile ?? "ci.yml",
      headBranch: input.headBranch ?? repo.defaultBranch,
      headSha,
      runNumber: 1,
      runAttempt: 1,
      event: input.event ?? "push",
      status: input.status ?? "completed",
      conclusion: input.conclusion === undefined ? "success" : input.conclusion,
      author: input.author ?? BOT.login,
      createdAt: now,
      updatedAt: now,
      jobs: [],
    }
    const builtJobs = jobs.map((job) => ({ ...job, runId: run.id }))
    run.jobs.push(...builtJobs)
    repo.nextRunId += 1
    repo.runs.set(run.id, run)
    return run
  }

  addNotification(input: FakeNotificationInput): FakeNotification {
    const updatedAt = input.updatedAt ?? this.tick()
    const notification: FakeNotification = {
      id: String(this.nextNotificationId),
      repository: input.repository,
      subjectTitle: input.subjectTitle,
      subjectUrl: input.subjectUrl ?? null,
      subjectType: input.subjectType ?? "Issue",
      latestCommentUrl: input.latestCommentUrl ?? null,
      reason: input.reason,
      unread: input.unread ?? true,
      updatedAt,
      lastReadAt: input.lastReadAt ?? null,
      participating: input.participating ?? true,
    }
    this.nextNotificationId += 1
    this.notifications.push(notification)
    this.notificationModifiedAt = Math.max(this.notificationModifiedAt, Date.parse(updatedAt))
    this.notificationVersion += 1
    return notification
  }

  private jobOf(repo: FakeRepo, runId: number, input: FakeJobInput, now: string): FakeJob {
    const id = repo.nextJobId
    repo.nextJobId += 1
    const steps = (input.steps ?? []).map((step, index) => ({
      name: step.name,
      status: step.status ?? "completed",
      conclusion: step.conclusion === undefined ? "success" : step.conclusion,
      number: index + 1,
      startedAt: now,
      completedAt: now,
    }))
    return {
      id,
      runId,
      runAttempt: 1,
      name: input.name,
      status: input.status ?? "completed",
      conclusion: input.conclusion === undefined ? "success" : input.conclusion,
      startedAt: now,
      completedAt: now,
      steps,
      logs: input.logs ?? "",
    }
  }

  private commitFile(
    repo: FakeRepo,
    branch: string,
    path: string,
    bytes: Buffer,
    message: string,
    author: FakeGitHubUser,
  ): FakeCommit {
    const parent = this.resolveRef(repo, branch) ?? repo.branches.get(repo.defaultBranch)
    if (parent === undefined) throw new Error(`no fake branch ${branch}`)
    const tree = new Map(repo.trees.get(parent) ?? new Map<string, FakeFile>())
    const previous = tree.get(path)
    tree.set(path, { content: bytes, sha: makeSha(`${path}:${bytes.toString("base64")}`) })
    return this.storeCommit(repo, branch, parent, tree, message, author, [
      {
        filename: path,
        status: previous === undefined ? "added" : "modified",
        additions: bytes.toString("utf8").split("\n").length,
        deletions:
          previous === undefined ? 0 : previous.content.toString("utf8").split("\n").length,
        changes: bytes.toString("utf8").split("\n").length,
        patch: `@@ -1 +1 @@\n-${previous?.content.toString("utf8") ?? ""}\n+${bytes.toString("utf8")}`,
      },
    ])
  }

  private deleteFile(
    repo: FakeRepo,
    branch: string,
    path: string,
    message: string,
    author: FakeGitHubUser,
  ): FakeCommit {
    const parent = this.resolveRef(repo, branch) ?? repo.branches.get(repo.defaultBranch)
    if (parent === undefined) throw new Error(`no fake branch ${branch}`)
    const tree = new Map(repo.trees.get(parent) ?? new Map<string, FakeFile>())
    const previous = tree.get(path)
    if (previous === undefined) throw new Error(`no fake file ${path}`)
    tree.delete(path)
    return this.storeCommit(repo, branch, parent, tree, message, author, [
      {
        filename: path,
        status: "removed",
        additions: 0,
        deletions: previous.content.toString("utf8").split("\n").length,
        changes: previous.content.toString("utf8").split("\n").length,
      },
    ])
  }

  private storeCommit(
    repo: FakeRepo,
    branch: string,
    parent: string,
    tree: Map<string, FakeFile>,
    message: string,
    author: FakeGitHubUser,
    files: readonly FakeCommitFile[],
  ): FakeCommit {
    const now = this.tick()
    const sha = makeSha(`${repo.owner}/${repo.name}:${branch}:${now}:${message}`)
    const commit: FakeCommit = {
      sha,
      message,
      authorLogin: author.login,
      authorName: author.name,
      authorEmail: author.email ?? "",
      date: now,
      parents: [parent],
      files,
    }
    repo.commits.set(sha, commit)
    repo.trees.set(sha, tree)
    repo.branches.set(branch, sha)
    repo.pushedAt = now
    return commit
  }

  private touchItem(repo: FakeRepo, number: number, now: string): void {
    const issue = repo.issues.get(number)
    if (issue !== undefined) issue.updatedAt = now
    const pull = repo.pulls.get(number)
    if (pull !== undefined) pull.updatedAt = now
  }

  private resolveRef(repo: FakeRepo, ref: string): string | undefined {
    for (const [name, sha] of repo.branches) if (name === ref) return sha
    for (const [name, sha] of repo.tags) if (name === ref) return sha
    return repo.commits.has(ref) ? ref : undefined
  }

  private fullName(repo: FakeRepo): string {
    return `${repo.owner}/${repo.name}`
  }

  private tokenKindHeaders(token: FakeToken): Record<string, string> {
    return token.kind === "classic" ? { "x-oauth-scopes": token.scopes.join(", ") } : {}
  }

  private notificationsAllowed(token: FakeToken): boolean {
    return (
      token.kind === "classic" &&
      (token.scopes.includes("notifications") || token.scopes.includes("repo"))
    )
  }

  private repoJson(repo: FakeRepo): Record<string, unknown> {
    return {
      id: Number.parseInt(makeSha(this.fullName(repo)).slice(0, 8), 16),
      name: repo.name,
      full_name: this.fullName(repo),
      owner: { login: repo.owner },
      private: repo.private,
      visibility: repo.private ? "private" : "public",
      html_url: `https://github.com/${this.fullName(repo)}`,
      description: repo.description,
      fork: repo.fork,
      default_branch: repo.defaultBranch,
      archived: repo.archived,
      topics: repo.topics,
      pushed_at: repo.pushedAt,
    }
  }

  private userJson(login: string): Record<string, unknown> {
    const user = this.users.get(login)
    return { login, id: user?.id ?? 0 }
  }

  private issueJson(repo: FakeRepo, issue: FakeIssue): Record<string, unknown> {
    return {
      id: issue.number,
      number: issue.number,
      title: issue.title,
      body: issue.body,
      state: issue.state,
      state_reason: issue.stateReason,
      locked: issue.locked,
      labels: issue.labels.map((name) => ({ name })),
      assignees: issue.assignees.map((login) => this.userJson(login)),
      user: this.userJson(issue.author),
      milestone: issue.milestone,
      comments: [...repo.comments.values()].filter(
        (comment) => comment.issueNumber === issue.number,
      ).length,
      created_at: issue.createdAt,
      updated_at: issue.updatedAt,
      closed_at: issue.closedAt,
      html_url: `https://github.com/${this.fullName(repo)}/issues/${issue.number}`,
      url: `${this.url}/repos/${this.fullName(repo)}/issues/${issue.number}`,
    }
  }

  private pullJson(repo: FakeRepo, pull: FakePull): Record<string, unknown> {
    return {
      id: pull.number,
      number: pull.number,
      title: pull.title,
      body: pull.body,
      state: pull.state,
      draft: pull.draft,
      merged: pull.merged,
      mergeable: pull.mergeable,
      mergeable_state: pull.mergeableState,
      labels: pull.labels.map((name) => ({ name })),
      assignees: pull.assignees.map((login) => this.userJson(login)),
      user: this.userJson(pull.author),
      milestone: pull.milestone,
      head: {
        ref: pull.headRef,
        sha: pull.headSha,
        label: `${repo.owner}:${pull.headRef}`,
        user: this.userJson(repo.owner),
      },
      base: {
        ref: pull.baseRef,
        sha: pull.baseSha,
        label: `${repo.owner}:${pull.baseRef}`,
        user: this.userJson(repo.owner),
      },
      created_at: pull.createdAt,
      updated_at: pull.updatedAt,
      closed_at: pull.closedAt,
      merged_at: pull.mergedAt,
      merge_commit_sha: pull.mergeCommitSha,
      html_url: `https://github.com/${this.fullName(repo)}/pull/${pull.number}`,
      url: `${this.url}/repos/${this.fullName(repo)}/pulls/${pull.number}`,
      changed_files: pull.changedFiles,
      additions: pull.additions,
      deletions: pull.deletions,
      commits: pull.commits,
    }
  }

  private pullIssueJson(repo: FakeRepo, pull: FakePull): Record<string, unknown> {
    return {
      ...this.pullJson(repo, pull),
      pull_request: {
        url: `${this.url}/repos/${this.fullName(repo)}/pulls/${pull.number}`,
        html_url: `https://github.com/${this.fullName(repo)}/pull/${pull.number}`,
      },
    }
  }

  private itemJson(repo: FakeRepo, number: number): Record<string, unknown> | undefined {
    const issue = repo.issues.get(number)
    if (issue !== undefined) return this.issueJson(repo, issue)
    const pull = repo.pulls.get(number)
    if (pull !== undefined) return this.pullIssueJson(repo, pull)
    return undefined
  }

  private commentJson(repo: FakeRepo, comment: FakeComment): Record<string, unknown> {
    return {
      id: comment.id,
      body: comment.body,
      user: this.userJson(comment.author),
      created_at: comment.createdAt,
      updated_at: comment.updatedAt,
      html_url: `https://github.com/${this.fullName(repo)}/issues/${comment.issueNumber}#issuecomment-${comment.id}`,
      issue_url: `${this.url}/repos/${this.fullName(repo)}/issues/${comment.issueNumber}`,
    }
  }

  private reviewJson(repo: FakeRepo, review: FakeReview): Record<string, unknown> {
    return {
      id: review.id,
      body: review.body,
      state: review.state,
      user: this.userJson(review.author),
      submitted_at: review.submittedAt,
      commit_id: review.commitId,
      html_url: `https://github.com/${this.fullName(repo)}/pull/${review.pullNumber}#pullrequestreview-${review.id}`,
    }
  }

  private reviewCommentJson(repo: FakeRepo, comment: FakeReviewComment): Record<string, unknown> {
    return {
      id: comment.id,
      pull_request_review_id: comment.reviewId,
      body: comment.body,
      path: comment.path,
      line: comment.line,
      side: comment.side,
      start_line: comment.startLine,
      start_side: comment.startSide,
      diff_hunk: comment.diffHunk,
      user: this.userJson(comment.author),
      created_at: comment.createdAt,
      updated_at: comment.updatedAt,
      in_reply_to_id: comment.inReplyToId,
      html_url: `https://github.com/${this.fullName(repo)}/pull/${comment.pullNumber}#discussion_r${comment.id}`,
    }
  }

  private releaseJson(repo: FakeRepo, release: FakeRelease): Record<string, unknown> {
    return {
      id: release.id,
      tag_name: release.tag,
      target_commitish: release.target,
      name: release.name,
      body: release.body,
      draft: release.draft,
      prerelease: release.prerelease,
      author: this.userJson(release.author),
      created_at: release.createdAt,
      published_at: release.publishedAt,
      html_url: `https://github.com/${this.fullName(repo)}/releases/tag/${release.tag}`,
    }
  }

  private jobJson(repo: FakeRepo, job: FakeJob): Record<string, unknown> {
    const run = repo.runs.get(job.runId)
    return {
      id: job.id,
      run_id: job.runId,
      run_attempt: job.runAttempt,
      name: job.name,
      status: job.status,
      conclusion: job.conclusion,
      started_at: job.startedAt,
      completed_at: job.completedAt,
      html_url: `https://github.com/${this.fullName(repo)}/actions/runs/${job.runId}/job/${job.id}`,
      steps: job.steps.map((step) => ({
        name: step.name,
        status: step.status,
        conclusion: step.conclusion,
        number: step.number,
        started_at: step.startedAt,
        completed_at: step.completedAt,
      })),
      workflow_name: run?.name ?? "",
      head_branch: run?.headBranch ?? "",
      head_sha: run?.headSha ?? "",
    }
  }

  private runJson(repo: FakeRepo, run: FakeWorkflowRun): Record<string, unknown> {
    return {
      id: run.id,
      name: run.name,
      workflow_id: run.workflowId,
      head_branch: run.headBranch,
      head_sha: run.headSha,
      run_number: run.runNumber,
      run_attempt: run.runAttempt,
      event: run.event,
      status: run.status,
      conclusion: run.conclusion,
      actor: this.userJson(run.author),
      created_at: run.createdAt,
      updated_at: run.updatedAt,
      html_url: `https://github.com/${this.fullName(repo)}/actions/runs/${run.id}`,
      jobs: run.jobs.map((job) => this.jobJson(repo, job)),
    }
  }

  private notificationJson(notification: FakeNotification): Record<string, unknown> {
    const repo = this.repos.get(notification.repository)
    const owner = notification.repository.split("/")[0] ?? ""
    return {
      id: notification.id,
      repository:
        repo === undefined
          ? { full_name: notification.repository, owner: { login: owner } }
          : this.repoJson(repo),
      subject: {
        title: notification.subjectTitle,
        url: notification.subjectUrl,
        latest_comment_url: notification.latestCommentUrl,
        type: notification.subjectType,
      },
      reason: notification.reason,
      unread: notification.unread,
      updated_at: notification.updatedAt,
      last_read_at: notification.lastReadAt,
      url: `${this.url}/notifications/threads/${notification.id}`,
      subscription_url: `${this.url}/notifications/threads/${notification.id}/subscription`,
    }
  }

  private notificationMatches(
    notification: FakeNotification,
    query: Readonly<Record<string, string>>,
  ): boolean {
    if (query.all !== "true" && !notification.unread) return false
    if (query.participating === "true" && !notification.participating) return false
    if (query.since !== undefined && notification.updatedAt < query.since) return false
    if (query.before !== undefined && notification.updatedAt >= query.before) return false
    return true
  }

  private pathMatches(failure: StoredFailure, method: string, path: string): boolean {
    if (failure.method !== undefined && failure.method !== method) return false
    if (failure.path === undefined) return true
    if (typeof failure.path === "string") return failure.path === path
    return failure.path.test(path)
  }

  private async bodyOf(request: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = []
    for await (const chunk of request)
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    return Buffer.concat(chunks)
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
      const method = request.method ?? "GET"
      const url = new URL(request.url ?? "/", "http://fake")
      const path = url.pathname
      const query = Object.fromEntries(url.searchParams)
      const body = await this.bodyOf(request)
      this.calls.push({ method, path, query, headers: request.headers, body })
      if (path.startsWith("/fake-logs/")) {
        this.serveFakeLog(response, path)
        return
      }
      const authorization = request.headers.authorization ?? ""
      const tokenValue = authorization.startsWith("Bearer ") ? authorization.slice(7) : ""
      const token = this.tokens.get(tokenValue)
      if (token === undefined) {
        this.sendJson(response, {}, 401, { message: "Bad credentials" })
        return
      }
      const baseHeaders = this.tokenKindHeaders(token)
      const index = this.failures.findIndex((failure) => this.pathMatches(failure, method, path))
      if (index >= 0) {
        const failure = this.failures[index]
        this.failures.splice(index, 1)
        const headers = { ...baseHeaders, ...(failure.headers ?? {}) }
        const status = failure.status
        if (status >= 300 && status < 400) {
          response.writeHead(status, headers)
          response.end()
          return
        }
        if (failure.body !== undefined) {
          this.sendJson(response, headers, status, failure.body)
          return
        }
        if (failure.message !== undefined) {
          this.sendJson(response, headers, status, { message: failure.message })
          return
        }
        response.writeHead(status, headers)
        response.end()
        return
      }
      await this.route(request.headers, response, method, path, query, body, token, baseHeaders)
    } catch (error) {
      this.sendJson(response, {}, 500, {
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  private sendJson(
    response: ServerResponse,
    headers: Readonly<Record<string, string>>,
    status: number,
    value: unknown,
  ): void {
    response.writeHead(status, {
      ...headers,
      "content-type": "application/json; charset=utf-8",
    })
    response.end(JSON.stringify(value))
  }

  private sendEmpty(
    response: ServerResponse,
    headers: Readonly<Record<string, string>>,
    status: number,
  ): void {
    response.writeHead(status, headers)
    response.end()
  }

  private sendText(
    response: ServerResponse,
    headers: Readonly<Record<string, string>>,
    status: number,
    text: string,
  ): void {
    response.writeHead(status, {
      ...headers,
      "content-type": "text/plain; charset=utf-8",
    })
    response.end(text)
  }

  private pageHeaders(
    path: string,
    query: Readonly<Record<string, string>>,
    page: number,
    hasNext: boolean,
    headers: Readonly<Record<string, string>>,
  ): Record<string, string> {
    if (!hasNext) return { ...headers }
    const params = new URLSearchParams(query)
    params.set("page", String(page + 1))
    return { ...headers, link: `<${this.url}${path}?${params.toString()}>; rel="next"` }
  }

  private serveFakeLog(response: ServerResponse, path: string): void {
    const segments = pathSegments(path.slice("/fake-logs/".length))
    const [owner, name, id] = segments
    if (owner === undefined || name === undefined || id === undefined) {
      this.sendJson(response, {}, 404, { message: "Not Found" })
      return
    }
    const repo = this.repos.get(`${owner}/${name}`)
    const job =
      repo === undefined
        ? undefined
        : [...repo.runs.values()].flatMap((run) => run.jobs).find((item) => String(item.id) === id)
    if (job === undefined) {
      this.sendJson(response, {}, 404, { message: "Not Found" })
      return
    }
    this.sendText(response, {}, 200, job.logs)
  }

  private async route(
    requestHeaders: Readonly<Record<string, string | string[] | undefined>>,
    response: ServerResponse,
    method: string,
    path: string,
    query: Readonly<Record<string, string>>,
    body: Buffer,
    token: FakeToken,
    baseHeaders: Readonly<Record<string, string>>,
  ): Promise<void> {
    const json = (status: number, value: unknown, headers: Readonly<Record<string, string>> = {}) =>
      this.sendJson(response, { ...baseHeaders, ...headers }, status, value)
    const empty = (status: number, headers: Readonly<Record<string, string>> = {}) =>
      this.sendEmpty(response, { ...baseHeaders, ...headers }, status)
    const parsed = body.length === 0 ? {} : this.parseJson(body)
    const user = token.user
    if (path === "/user" && method === "GET") {
      json(200, {
        id: user.id,
        login: user.login,
        name: user.name,
        email: user.email,
      })
      return
    }
    if (path === "/notifications") {
      if (!this.notificationsAllowed(token)) {
        json(403, { message: "Resource not accessible by personal access token" })
        return
      }
      if (method === "GET") {
        this.listNotifications(response, query, baseHeaders, requestHeaders)
        return
      }
      if (method === "PUT") {
        const lastReadAt = nullableStringOf(asRecord(parsed).last_read_at)
        for (const notification of this.notifications) {
          if (lastReadAt === null || notification.updatedAt <= lastReadAt)
            notification.unread = false
          if (lastReadAt !== null) notification.lastReadAt = lastReadAt
        }
        this.notificationModifiedAt = Math.max(
          this.notificationModifiedAt + 1000,
          Date.parse(this.nowIso()),
        )
        this.notificationVersion += 1
        json(205, {})
        return
      }
    }
    const threadMatch = /^\/notifications\/threads\/([^/]+)$/.exec(path)
    if (threadMatch !== null && method === "PATCH") {
      if (!this.notificationsAllowed(token)) {
        json(403, { message: "Resource not accessible by personal access token" })
        return
      }
      const notification = this.notifications.find((item) => item.id === threadMatch[1])
      if (notification === undefined) {
        json(404, { message: "Not Found" })
        return
      }
      notification.unread = false
      notification.lastReadAt = this.tick()
      this.notificationModifiedAt = Math.max(
        this.notificationModifiedAt + 1000,
        Date.parse(notification.lastReadAt),
      )
      this.notificationVersion += 1
      empty(205)
      return
    }
    const searchMatch = /^\/search\/(repositories|issues|code|commits)$/.exec(path)
    if (searchMatch !== null && method === "GET") {
      this.searchRoute(response, searchMatch[1] ?? "", query, baseHeaders)
      return
    }
    const repoMatch = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(path)
    if (repoMatch === null) {
      json(404, { message: "Not Found" })
      return
    }
    const owner = decodeURIComponent(repoMatch[1] ?? "")
    const name = decodeURIComponent(repoMatch[2] ?? "")
    const rest = repoMatch[3] ?? ""
    const repo = this.repos.get(`${owner}/${name}`)
    if (repo === undefined) {
      json(404, { message: "Not Found" })
      return
    }
    if (await this.routeRepo(response, method, rest, query, parsed, user, repo, baseHeaders)) {
      return
    }
    json(404, { message: "Not Found" })
  }

  private parseJson(body: Buffer): unknown {
    try {
      return JSON.parse(body.toString("utf8"))
    } catch {
      return {}
    }
  }

  private listNotifications(
    response: ServerResponse,
    query: Readonly<Record<string, string>>,
    baseHeaders: Readonly<Record<string, string>>,
    requestHeaders: Readonly<Record<string, string | string[] | undefined>>,
  ): void {
    const etag = `"v${this.notificationVersion}"`
    const lastModifiedMs = Math.floor(this.notificationModifiedAt / 1000) * 1000
    const lastModified = new Date(lastModifiedMs).toUTCString()
    const headers = {
      ...baseHeaders,
      etag,
      "last-modified": lastModified,
      "x-poll-interval": String(this.pollInterval),
    }
    const noneMatch = requestHeaders["if-none-match"]
    const modifiedSince = requestHeaders["if-modified-since"]
    if (typeof noneMatch === "string" && noneMatch === etag) {
      this.sendEmpty(response, headers, 304)
      return
    }
    if (
      !this.ignoreIfModifiedSince &&
      typeof modifiedSince === "string" &&
      Date.parse(modifiedSince) >= lastModifiedMs
    ) {
      this.sendEmpty(response, headers, 304)
      return
    }
    const filtered = this.notifications
      .filter((notification) => this.notificationMatches(notification, query))
      .sort((left, right) => compareIso(right.updatedAt, left.updatedAt))
    const page = pageOf(filtered, query, 50, 50)
    const pageHeaders = this.pageHeaders("/notifications", query, page.page, page.hasNext, headers)
    this.sendJson(
      response,
      pageHeaders,
      200,
      page.items.map((item) => this.notificationJson(item)),
    )
  }

  private async routeRepo(
    response: ServerResponse,
    method: string,
    rest: string,
    query: Readonly<Record<string, string>>,
    parsed: unknown,
    user: FakeGitHubUser,
    repo: FakeRepo,
    baseHeaders: Readonly<Record<string, string>>,
  ): Promise<boolean> {
    const json = (status: number, value: unknown, headers: Readonly<Record<string, string>> = {}) =>
      this.sendJson(response, { ...baseHeaders, ...headers }, status, value)
    const empty = (status: number, headers: Readonly<Record<string, string>> = {}) =>
      this.sendEmpty(response, { ...baseHeaders, ...headers }, status)
    const body = asRecord(parsed)
    if (rest === "" && method === "GET") {
      json(200, this.repoJson(repo))
      return true
    }
    if (rest === "/contents" || rest.startsWith("/contents/")) {
      return this.contentsRoute(response, method, rest, query, body, user, repo, baseHeaders)
    }
    if (rest === "/issues" && method === "GET") {
      const items = this.issueList(repo, query)
      const page = pageOf(items, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/issues`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        page.items.map((item) =>
          item.kind === "issue"
            ? this.issueJson(repo, item.issue)
            : this.pullIssueJson(repo, item.pull),
        ),
        headers,
      )
      return true
    }
    if (rest === "/issues" && method === "POST") {
      const created = this.createIssue(repo, body, user)
      if (created === undefined) {
        json(422, { message: "Validation Failed" })
        return true
      }
      json(201, this.issueJson(repo, created))
      return true
    }
    const issueMatch = /^\/issues\/(\d+)$/.exec(rest)
    if (issueMatch !== null) {
      const number = Number(issueMatch[1])
      if (method === "GET") {
        const item = this.itemJson(repo, number)
        if (item === undefined) {
          json(404, { message: "Not Found" })
          return true
        }
        json(200, item)
        return true
      }
      if (method === "PATCH") {
        const item = this.updateItem(repo, number, body)
        if (item === undefined) {
          json(404, { message: "Not Found" })
          return true
        }
        json(200, item)
        return true
      }
    }
    const commentsMatch = /^\/issues\/(\d+)\/comments$/.exec(rest)
    if (commentsMatch !== null) {
      const number = Number(commentsMatch[1])
      if (method === "GET") {
        const items = [...repo.comments.values()].filter(
          (comment) => comment.issueNumber === number,
        )
        const page = pageOf(items, query, 30, 100)
        const headers = this.pageHeaders(
          `${this.url}/repos/${this.fullName(repo)}/issues/${number}/comments`,
          query,
          page.page,
          page.hasNext,
          {},
        )
        json(
          200,
          page.items.map((comment) => this.commentJson(repo, comment)),
          headers,
        )
        return true
      }
      if (method === "POST") {
        if (this.itemJson(repo, number) === undefined) {
          json(404, { message: "Not Found" })
          return true
        }
        const now = this.tick()
        const comment: FakeComment = {
          id: repo.nextCommentId,
          issueNumber: number,
          body: stringOf(body.body),
          author: user.login,
          createdAt: now,
          updatedAt: now,
        }
        repo.nextCommentId += 1
        repo.comments.set(comment.id, comment)
        this.touchItem(repo, number, now)
        json(201, this.commentJson(repo, comment))
        return true
      }
    }
    const commentMatch = /^\/issues\/comments\/(\d+)$/.exec(rest)
    if (commentMatch !== null) {
      const id = Number(commentMatch[1])
      const comment = repo.comments.get(id)
      if (comment === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      if (method === "GET") {
        json(200, this.commentJson(repo, comment))
        return true
      }
      if (comment.author !== user.login) {
        json(403, { message: "Resource not accessible by personal access token" })
        return true
      }
      if (method === "PATCH") {
        comment.body = stringOf(body.body, comment.body)
        comment.updatedAt = this.tick()
        json(200, this.commentJson(repo, comment))
        return true
      }
      if (method === "DELETE") {
        repo.comments.delete(id)
        empty(204)
        return true
      }
    }
    if (rest === "/pulls" && method === "GET") {
      const items = this.pullList(repo, query)
      const page = pageOf(items, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/pulls`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        page.items.map((pull) => this.pullJson(repo, pull)),
        headers,
      )
      return true
    }
    if (rest === "/pulls" && method === "POST") {
      const created = this.createPull(repo, body, user)
      if (created === undefined) {
        json(422, { message: "Validation Failed" })
        return true
      }
      json(201, this.pullJson(repo, created))
      return true
    }
    const pullMatch = /^\/pulls\/(\d+)$/.exec(rest)
    if (pullMatch !== null) {
      const number = Number(pullMatch[1])
      const pull = repo.pulls.get(number)
      if (pull === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      if (method === "GET") {
        json(200, this.pullJson(repo, pull))
        return true
      }
      if (method === "PATCH") {
        this.updatePull(repo, pull, body)
        json(200, this.pullJson(repo, pull))
        return true
      }
    }
    const filesMatch = /^\/pulls\/(\d+)\/files$/.exec(rest)
    if (filesMatch !== null && method === "GET") {
      const pull = repo.pulls.get(Number(filesMatch[1]))
      if (pull === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      const page = pageOf(pull.files, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/pulls/${pull.number}/files`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        page.items.map((file) => ({
          filename: file.filename,
          status: file.status,
          additions: file.additions,
          deletions: file.deletions,
          changes: file.changes,
          ...(file.patch === undefined ? {} : { patch: file.patch }),
          ...(file.previousFilename === undefined
            ? {}
            : { previous_filename: file.previousFilename }),
          ...(file.sha === undefined ? {} : { sha: file.sha }),
        })),
        headers,
      )
      return true
    }
    const reviewsMatch = /^\/pulls\/(\d+)\/reviews$/.exec(rest)
    if (reviewsMatch !== null) {
      const number = Number(reviewsMatch[1])
      const pull = repo.pulls.get(number)
      if (pull === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      if (method === "GET") {
        const items = [...repo.reviews.values()]
          .filter((review) => review.pullNumber === number)
          .sort((left, right) => compareIso(left.submittedAt, right.submittedAt))
        const page = pageOf(items, query, 30, 100)
        const headers = this.pageHeaders(
          `${this.url}/repos/${this.fullName(repo)}/pulls/${number}/reviews`,
          query,
          page.page,
          page.hasNext,
          {},
        )
        json(
          200,
          page.items.map((review) => this.reviewJson(repo, review)),
          headers,
        )
        return true
      }
      if (method === "POST") {
        const event = stringOf(body.event).toUpperCase()
        const reviewBody = stringOf(body.body)
        const comments = Array.isArray(body.comments) ? body.comments.map(asRecord) : []
        if (event === "" || !["APPROVE", "REQUEST_CHANGES", "COMMENT"].includes(event)) {
          json(422, { message: "Validation Failed" })
          return true
        }
        if (
          (event === "COMMENT" || event === "REQUEST_CHANGES") &&
          reviewBody === "" &&
          comments.length === 0
        ) {
          json(422, { message: "Validation Failed" })
          return true
        }
        const state =
          event === "APPROVE"
            ? "APPROVED"
            : event === "REQUEST_CHANGES"
              ? "CHANGES_REQUESTED"
              : "COMMENTED"
        const review = this.addReview(repo, {
          pullNumber: number,
          body: reviewBody,
          state,
          author: user.login,
          commitId: stringOf(body.commit_id, pull.headSha),
        })
        for (const comment of comments) {
          const created = this.addReviewComment(repo, {
            pullNumber: number,
            body: stringOf(comment.body),
            path: stringOf(comment.path),
            line: integerOf(comment.line) ?? null,
            side: nullableStringOf(comment.side),
            startLine: integerOf(comment.start_line) ?? null,
            startSide: nullableStringOf(comment.start_side),
            reviewId: review.id,
            author: user.login,
          })
          void created
        }
        pull.updatedAt = this.tick()
        json(200, this.reviewJson(repo, review))
        return true
      }
    }
    const reviewCommentsMatch = /^\/pulls\/(\d+)\/comments$/.exec(rest)
    if (reviewCommentsMatch !== null && method === "GET") {
      const pull = repo.pulls.get(Number(reviewCommentsMatch[1]))
      if (pull === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      const items = [...repo.reviewComments.values()].filter(
        (comment) => comment.pullNumber === pull.number,
      )
      const page = pageOf(items, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/pulls/${pull.number}/comments`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        page.items.map((comment) => this.reviewCommentJson(repo, comment)),
        headers,
      )
      return true
    }
    const mergeMatch = /^\/pulls\/(\d+)\/merge$/.exec(rest)
    if (mergeMatch !== null && method === "PUT") {
      const number = Number(mergeMatch[1])
      const pull = repo.pulls.get(number)
      if (pull === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      const expected = stringOf(body.sha)
      if (expected !== "" && expected !== pull.headSha) {
        json(409, { message: "Head branch was modified. Review and try the merge again." })
        return true
      }
      if (!pull.mergeable || pull.draft || pull.state !== "open" || pull.merged) {
        json(405, { message: "Pull Request is not mergeable" })
        return true
      }
      const now = this.tick()
      const mergeSha = makeSha(`${this.fullName(repo)}:merge:${number}:${now}`)
      const tree = new Map(repo.trees.get(pull.baseSha) ?? new Map<string, FakeFile>())
      const commit: FakeCommit = {
        sha: mergeSha,
        message: stringOf(body.commit_message, `Merge pull request #${number}`),
        authorLogin: user.login,
        authorName: user.name,
        authorEmail: user.email ?? "",
        date: now,
        parents: [pull.baseSha, pull.headSha],
        files: [],
      }
      repo.commits.set(mergeSha, commit)
      repo.trees.set(mergeSha, tree)
      repo.branches.set(pull.baseRef, mergeSha)
      pull.merged = true
      pull.state = "closed"
      pull.closedAt = now
      pull.mergedAt = now
      pull.mergeCommitSha = mergeSha
      pull.updatedAt = now
      repo.pushedAt = now
      json(200, { sha: mergeSha, merged: true, message: "Pull Request successfully merged" })
      return true
    }
    if (rest === "/commits" && method === "GET") {
      const commits = this.commitList(repo, query)
      const page = pageOf(commits, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/commits`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        page.items.map((commit) => this.commitListItem(repo, commit)),
        headers,
      )
      return true
    }
    const commitMatch = /^\/commits\/([^/]+)$/.exec(rest)
    if (commitMatch !== null && method === "GET") {
      const commit = repo.commits.get(decodeURIComponent(commitMatch[1] ?? ""))
      if (commit === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      json(200, this.commitJson(repo, commit))
      return true
    }
    if (rest === "/branches" && method === "GET") {
      const items = [...repo.branches.entries()].map(([name, sha]) => ({
        name,
        commit: { sha },
        protected: false,
      }))
      const page = pageOf(items, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/branches`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(200, page.items, headers)
      return true
    }
    const branchMatch = /^\/branches\/(.+)$/.exec(rest)
    if (branchMatch !== null && method === "GET") {
      const branch = decodeURIComponent(branchMatch[1] ?? "")
      const sha = repo.branches.get(branch)
      if (sha === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      json(200, { name: branch, commit: { sha }, protected: false })
      return true
    }
    if (rest === "/git/refs" && method === "POST") {
      const ref = stringOf(body.ref)
      const sha = stringOf(body.sha)
      const prefix = "refs/heads/"
      if (
        !ref.startsWith(prefix) ||
        sha === "" ||
        !repo.commits.has(sha) ||
        repo.branches.has(ref.slice(prefix.length))
      ) {
        json(422, { message: "Reference already exists" })
        return true
      }
      repo.branches.set(ref.slice(prefix.length), sha)
      json(201, { ref, object: { sha, type: "commit" } })
      return true
    }
    if (rest === "/releases" && method === "GET") {
      const items = [...repo.releases.values()]
      const page = pageOf(items, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/releases`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        page.items.map((release) => this.releaseJson(repo, release)),
        headers,
      )
      return true
    }
    if (rest === "/releases" && method === "POST") {
      const tag = stringOf(body.tag_name)
      if (tag === "") {
        json(422, { message: "Validation Failed" })
        return true
      }
      if ([...repo.releases.values()].some((release) => release.tag === tag)) {
        json(422, { message: "Validation Failed" })
        return true
      }
      const target = stringOf(body.target_commitish, repo.defaultBranch)
      const release = this.addRelease(repo, {
        tag,
        target,
        name: stringOf(body.name, tag),
        body: stringOf(body.body),
        draft: booleanOf(body.draft),
        prerelease: booleanOf(body.prerelease),
        author: user.login,
      })
      json(201, this.releaseJson(repo, release))
      return true
    }
    const releaseMatch = /^\/releases\/tags\/(.+)$/.exec(rest)
    if (releaseMatch !== null && method === "GET") {
      const tag = decodeURIComponent(releaseMatch[1] ?? "")
      const release = [...repo.releases.values()].find((item) => item.tag === tag)
      if (release === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      json(200, this.releaseJson(repo, release))
      return true
    }
    if (rest === "/actions/runs" && method === "GET") {
      const items = this.runList(repo, query)
      const page = pageOf(items, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/actions/runs`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        {
          total_count: items.length,
          workflow_runs: page.items.map((run) => this.runJson(repo, run)),
        },
        headers,
      )
      return true
    }
    const workflowRunsMatch = /^\/actions\/workflows\/([^/]+)\/runs$/.exec(rest)
    if (workflowRunsMatch !== null && method === "GET") {
      const workflow = decodeURIComponent(workflowRunsMatch[1] ?? "")
      const items = this.runList(repo, query).filter(
        (run) => run.workflowFile === workflow || String(run.workflowId) === workflow,
      )
      const page = pageOf(items, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/actions/workflows/${workflow}/runs`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        {
          total_count: items.length,
          workflow_runs: page.items.map((run) => this.runJson(repo, run)),
        },
        headers,
      )
      return true
    }
    const runMatch = /^\/actions\/runs\/(\d+)$/.exec(rest)
    if (runMatch !== null && method === "GET") {
      const run = repo.runs.get(Number(runMatch[1]))
      if (run === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      json(200, this.runJson(repo, run))
      return true
    }
    const jobsMatch = /^\/actions\/runs\/(\d+)\/jobs$/.exec(rest)
    if (jobsMatch !== null && method === "GET") {
      const run = repo.runs.get(Number(jobsMatch[1]))
      if (run === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      const page = pageOf(run.jobs, query, 30, 100)
      const headers = this.pageHeaders(
        `${this.url}/repos/${this.fullName(repo)}/actions/runs/${run.id}/jobs`,
        query,
        page.page,
        page.hasNext,
        {},
      )
      json(
        200,
        { total_count: run.jobs.length, jobs: page.items.map((job) => this.jobJson(repo, job)) },
        headers,
      )
      return true
    }
    const rerunMatch = /^\/actions\/runs\/(\d+)\/rerun(?:-failed-jobs)?$/.exec(rest)
    if (rerunMatch !== null && method === "POST") {
      const run = repo.runs.get(Number(rerunMatch[1]))
      if (run === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      if (run.status !== "completed") {
        json(422, { message: "This workflow run is not completed" })
        return true
      }
      run.runAttempt += 1
      run.status = "in_progress"
      run.conclusion = null
      run.updatedAt = this.tick()
      json(201, {})
      return true
    }
    const jobMatch = /^\/actions\/jobs\/(\d+)$/.exec(rest)
    if (jobMatch !== null && method === "GET") {
      const job = [...repo.runs.values()]
        .flatMap((run) => run.jobs)
        .find((item) => item.id === Number(jobMatch[1]))
      if (job === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      json(200, this.jobJson(repo, job))
      return true
    }
    const logsMatch = /^\/actions\/jobs\/(\d+)\/logs$/.exec(rest)
    if (logsMatch !== null && method === "GET") {
      const job = [...repo.runs.values()]
        .flatMap((run) => run.jobs)
        .find((item) => item.id === Number(logsMatch[1]))
      if (job === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      empty(302, { location: `${this.url}/fake-logs/${repo.owner}/${repo.name}/${job.id}` })
      return true
    }
    if (rest.startsWith("/contents")) {
      return this.contentsRoute(response, method, rest, query, body, user, repo, baseHeaders)
    }
    return false
  }

  private contentsRoute(
    response: ServerResponse,
    method: string,
    rest: string,
    query: Readonly<Record<string, string>>,
    body: Record<string, unknown>,
    user: FakeGitHubUser,
    repo: FakeRepo,
    baseHeaders: Readonly<Record<string, string>>,
  ): boolean {
    const json = (status: number, value: unknown) =>
      this.sendJson(response, baseHeaders, status, value)
    const empty = (status: number) => this.sendEmpty(response, baseHeaders, status)
    const rawPath = /^\/contents(?:\/(.*))?$/.exec(rest)?.[1] ?? ""
    const path = pathSegments(rawPath).join("/")
    if (method === "GET") {
      const ref = query.ref ?? repo.defaultBranch
      const tree = this.repoTree(repo, ref)
      if (tree === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      const file = tree.get(path)
      if (file !== undefined) {
        json(200, {
          type: "file",
          encoding: "base64",
          size: file.content.byteLength,
          name: path.split("/").at(-1) ?? path,
          path,
          content: base64Of(file.content),
          sha: file.sha,
          url: `${this.url}/repos/${this.fullName(repo)}/contents/${path}`,
          html_url: `https://github.com/${this.fullName(repo)}/blob/${ref}/${path}`,
        })
        return true
      }
      const prefix = path === "" ? "" : `${path}/`
      const entries = new Map<string, Record<string, unknown>>()
      for (const [name, item] of tree.entries()) {
        if (!name.startsWith(prefix)) continue
        const rest = name.slice(prefix.length)
        const parts = rest.split("/")
        const direct = parts[0] ?? rest
        if (parts.length === 1) {
          entries.set(name, {
            type: "file",
            name: direct,
            path: name,
            sha: item.sha,
            size: item.content.byteLength,
            url: `${this.url}/repos/${this.fullName(repo)}/contents/${name}`,
            html_url: `https://github.com/${this.fullName(repo)}/blob/${ref}/${name}`,
          })
        } else {
          const directory = `${prefix}${direct}`
          if (!entries.has(directory)) {
            entries.set(directory, {
              type: "dir",
              name: direct,
              path: directory,
              url: `${this.url}/repos/${this.fullName(repo)}/contents/${directory}`,
              html_url: `https://github.com/${this.fullName(repo)}/tree/${ref}/${directory}`,
            })
          }
        }
      }
      if (entries.size === 0) {
        json(404, { message: "Not Found" })
        return true
      }
      json(200, [...entries.values()])
      return true
    }
    if (method === "PUT") {
      const branch = stringOf(body.branch, repo.defaultBranch)
      const message = stringOf(body.message)
      if (message === "" || !repo.branches.has(branch)) {
        json(422, { message: "Validation Failed" })
        return true
      }
      const parent = repo.branches.get(branch)
      if (parent === undefined) {
        json(422, { message: "Validation Failed" })
        return true
      }
      const tree = new Map(repo.trees.get(parent) ?? new Map<string, FakeFile>())
      const previous = tree.get(path)
      const content = contentOf(body)
      const sha = stringOf(body.sha)
      if (previous !== undefined && sha !== previous.sha) {
        json(409, { message: "sha does not match" })
        return true
      }
      if (previous === undefined && sha !== "") {
        json(422, { message: "Validation Failed" })
        return true
      }
      const commit = this.writeTreeFile(
        repo,
        branch,
        parent,
        tree,
        path,
        content,
        message,
        user,
        previous !== undefined ? "modified" : "added",
      )
      json(201, {
        content: {
          type: "file",
          name: path.split("/").at(-1) ?? path,
          path,
          sha: makeSha(`${path}:${base64Of(content)}`),
          size: content.byteLength,
        },
        commit: this.commitMeta(repo, commit),
      })
      return true
    }
    if (method === "DELETE") {
      const branch = stringOf(body.branch, repo.defaultBranch)
      const message = stringOf(body.message)
      const sha = stringOf(body.sha)
      const parent = repo.branches.get(branch)
      if (message === "" || parent === undefined) {
        json(422, { message: "Validation Failed" })
        return true
      }
      const tree = new Map(repo.trees.get(parent) ?? new Map<string, FakeFile>())
      const previous = tree.get(path)
      if (previous === undefined) {
        json(404, { message: "Not Found" })
        return true
      }
      if (sha === "" || sha !== previous.sha) {
        json(409, { message: "sha does not match" })
        return true
      }
      tree.delete(path)
      const commit = this.writeTreeFile(
        repo,
        branch,
        parent,
        tree,
        path,
        Buffer.alloc(0),
        message,
        user,
        "removed",
      )
      json(200, { content: null, commit: this.commitMeta(repo, commit) })
      return true
    }
    empty(405)
    return true
  }

  private writeTreeFile(
    repo: FakeRepo,
    branch: string,
    parent: string,
    tree: Map<string, FakeFile>,
    path: string,
    content: Buffer,
    message: string,
    user: FakeGitHubUser,
    status: "added" | "modified" | "removed",
  ): FakeCommit {
    const now = this.tick()
    const sha = makeSha(`${repo.owner}/${repo.name}:${branch}:${now}:${message}`)
    if (status !== "removed") {
      tree.set(path, { content, sha: makeSha(`${path}:${base64Of(content)}`) })
    }
    const commit: FakeCommit = {
      sha,
      message,
      authorLogin: user.login,
      authorName: user.name,
      authorEmail: user.email ?? "",
      date: now,
      parents: [parent],
      files: [
        {
          filename: path,
          status,
          additions: status === "removed" ? 0 : content.toString("utf8").split("\n").length,
          deletions: 0,
          changes: status === "removed" ? 0 : content.toString("utf8").split("\n").length,
        },
      ],
    }
    repo.commits.set(sha, commit)
    repo.trees.set(sha, tree)
    repo.branches.set(branch, sha)
    repo.pushedAt = now
    return commit
  }

  private commitMeta(repo: FakeRepo, commit: FakeCommit): Record<string, unknown> {
    return {
      sha: commit.sha,
      message: commit.message,
      html_url: `https://github.com/${this.fullName(repo)}/commit/${commit.sha}`,
      author: { name: commit.authorName, email: commit.authorEmail, date: commit.date },
      committer: { name: commit.authorName, email: commit.authorEmail, date: commit.date },
    }
  }

  private repoTree(repo: FakeRepo, ref: string): Map<string, FakeFile> | undefined {
    const sha = this.resolveRef(repo, ref)
    return sha === undefined ? undefined : repo.trees.get(sha)
  }

  private commitListItem(repo: FakeRepo, commit: FakeCommit): Record<string, unknown> {
    return {
      sha: commit.sha,
      commit: {
        message: commit.message,
        author: { name: commit.authorName, email: commit.authorEmail, date: commit.date },
        committer: { name: commit.authorName, email: commit.authorEmail, date: commit.date },
      },
      author: this.userJson(commit.authorLogin),
      html_url: `https://github.com/${this.fullName(repo)}/commit/${commit.sha}`,
      parents: commit.parents.map((sha) => ({ sha })),
    }
  }

  private commitJson(repo: FakeRepo, commit: FakeCommit): Record<string, unknown> {
    return {
      ...this.commitListItem(repo, commit),
      stats: {
        additions: commit.files.reduce((sum, file) => sum + file.additions, 0),
        deletions: commit.files.reduce((sum, file) => sum + file.deletions, 0),
        total: commit.files.reduce((sum, file) => sum + file.changes, 0),
      },
      files: commit.files.map((file) => ({
        filename: file.filename,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        changes: file.changes,
        ...(file.patch === undefined ? {} : { patch: file.patch }),
        ...(file.previousFilename === undefined
          ? {}
          : { previous_filename: file.previousFilename }),
      })),
    }
  }

  private commitList(repo: FakeRepo, query: Readonly<Record<string, string>>): FakeCommit[] {
    const ref = query.sha ?? repo.defaultBranch
    const head = this.resolveRef(repo, ref)
    const commits: FakeCommit[] = []
    let current = head
    while (current !== undefined) {
      const commit = repo.commits.get(current)
      if (commit === undefined) break
      const matchesPath =
        query.path === undefined || commit.files.some((file) => file.filename === query.path)
      const matchesAuthor = query.author === undefined || commit.authorLogin === query.author
      const matchesSince = query.since === undefined || commit.date >= query.since
      const matchesUntil = query.until === undefined || commit.date <= query.until
      if (matchesPath && matchesAuthor && matchesSince && matchesUntil) commits.push(commit)
      current = commit.parents[0]
    }
    return commits
  }

  private issueList(
    repo: FakeRepo,
    query: Readonly<Record<string, string>>,
  ): (
    | { readonly kind: "issue"; readonly issue: FakeIssue }
    | { readonly kind: "pull"; readonly pull: FakePull }
  )[] {
    const items: (
      | { readonly kind: "issue"; readonly issue: FakeIssue }
      | { readonly kind: "pull"; readonly pull: FakePull }
    )[] = [
      ...[...repo.issues.values()].map((issue) => ({ kind: "issue" as const, issue })),
      ...[...repo.pulls.values()].map((pull) => ({ kind: "pull" as const, pull })),
    ]
    const state = query.state ?? "open"
    const labels = (query.labels ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "")
    const filtered = items.filter((item) => {
      const stateValue = item.kind === "issue" ? item.issue.state : item.pull.state
      const itemLabels = item.kind === "issue" ? item.issue.labels : item.pull.labels
      const itemAssignees = item.kind === "issue" ? item.issue.assignees : item.pull.assignees
      const itemAuthor = item.kind === "issue" ? item.issue.author : item.pull.author
      const updatedAt = item.kind === "issue" ? item.issue.updatedAt : item.pull.updatedAt
      if (state !== "all" && stateValue !== state) return false
      if (!labels.every((label) => itemLabels.includes(label))) return false
      if (query.assignee !== undefined) {
        if (query.assignee === "none" && itemAssignees.length > 0) return false
        if (
          query.assignee !== "none" &&
          query.assignee !== "*" &&
          !itemAssignees.includes(query.assignee)
        )
          return false
      }
      if (query.creator !== undefined && query.creator !== itemAuthor) return false
      if (query.mentioned !== undefined && query.mentioned !== itemAuthor) return false
      if (query.since !== undefined && updatedAt < query.since) return false
      return true
    })
    const sort = query.sort ?? "created"
    const direction = query.direction === "asc" ? 1 : -1
    filtered.sort((left, right) => {
      const leftValue =
        sort === "updated"
          ? left.kind === "issue"
            ? left.issue.updatedAt
            : left.pull.updatedAt
          : left.kind === "issue"
            ? left.issue.createdAt
            : left.pull.createdAt
      const rightValue =
        sort === "updated"
          ? right.kind === "issue"
            ? right.issue.updatedAt
            : right.pull.updatedAt
          : right.kind === "issue"
            ? right.issue.createdAt
            : right.pull.createdAt
      return direction * compareIso(leftValue, rightValue)
    })
    return filtered
  }

  private pullList(repo: FakeRepo, query: Readonly<Record<string, string>>): FakePull[] {
    const state = query.state ?? "open"
    const items = [...repo.pulls.values()].filter((pull) => {
      if (state !== "all" && pull.state !== state) return false
      if (query.base !== undefined && pull.baseRef !== query.base) return false
      if (query.head !== undefined) {
        const wanted = query.head.includes(":") ? query.head.split(":")[1] : query.head
        if (wanted !== pull.headRef) return false
      }
      return true
    })
    const sort = query.sort ?? "created"
    const direction = query.direction === "asc" ? 1 : -1
    items.sort((left, right) => {
      const leftValue = sort === "updated" ? left.updatedAt : left.createdAt
      const rightValue = sort === "updated" ? right.updatedAt : right.createdAt
      return direction * compareIso(leftValue, rightValue)
    })
    return items
  }

  private createIssue(
    repo: FakeRepo,
    body: Record<string, unknown>,
    user: FakeGitHubUser,
  ): FakeIssue | undefined {
    const title = stringOf(body.title)
    if (title === "") return undefined
    return this.addIssue(repo, {
      title,
      body: stringOf(body.body),
      labels: stringListOf(body.labels),
      assignees: stringListOf(body.assignees),
      author: user.login,
    })
  }

  private createPull(
    repo: FakeRepo,
    body: Record<string, unknown>,
    user: FakeGitHubUser,
  ): FakePull | undefined {
    const title = stringOf(body.title)
    const head = stringOf(body.head)
    const base = stringOf(body.base)
    if (title === "" || head === "" || base === "") return undefined
    if (!repo.branches.has(head) || !repo.branches.has(base)) return undefined
    return this.addPull(repo, {
      title,
      body: stringOf(body.body),
      head,
      base,
      draft: booleanOf(body.draft),
      author: user.login,
    })
  }

  private updateItem(
    repo: FakeRepo,
    number: number,
    body: Record<string, unknown>,
  ): Record<string, unknown> | undefined {
    const issue = repo.issues.get(number)
    const pull = repo.pulls.get(number)
    if (issue === undefined && pull === undefined) return undefined
    const now = this.tick()
    if (issue !== undefined) {
      if (body.title !== undefined) issue.title = stringOf(body.title)
      if (body.body !== undefined) issue.body = stringOf(body.body)
      if (body.state !== undefined) {
        issue.state = stringOf(body.state) === "closed" ? "closed" : "open"
        issue.closedAt = issue.state === "closed" ? now : null
      }
      if (body.state_reason !== undefined) issue.stateReason = nullableStringOf(body.state_reason)
      if (Array.isArray(body.labels)) issue.labels = stringListOf(body.labels)
      if (Array.isArray(body.assignees)) issue.assignees = stringListOf(body.assignees)
      issue.updatedAt = now
      return this.issueJson(repo, issue)
    }
    if (pull !== undefined) {
      if (body.title !== undefined) pull.title = stringOf(body.title)
      if (body.body !== undefined) pull.body = stringOf(body.body)
      if (body.state !== undefined) {
        pull.state = stringOf(body.state) === "closed" ? "closed" : "open"
        pull.closedAt = pull.state === "closed" ? now : null
      }
      if (Array.isArray(body.labels)) pull.labels = stringListOf(body.labels)
      if (Array.isArray(body.assignees)) pull.assignees = stringListOf(body.assignees)
      pull.updatedAt = now
      return this.pullIssueJson(repo, pull)
    }
    return undefined
  }

  private updatePull(_repo: FakeRepo, pull: FakePull, body: Record<string, unknown>): void {
    const now = this.tick()
    if (body.title !== undefined) pull.title = stringOf(body.title)
    if (body.body !== undefined) pull.body = stringOf(body.body)
    if (body.base !== undefined) {
      const base = stringOf(body.base)
      const sha = this.resolveRef(_repo, base)
      if (sha !== undefined) {
        pull.baseRef = base
        pull.baseSha = sha
      }
    }
    if (body.state !== undefined) {
      pull.state = stringOf(body.state) === "closed" ? "closed" : "open"
      pull.closedAt = pull.state === "closed" ? now : null
    }
    pull.updatedAt = now
  }

  private runList(repo: FakeRepo, query: Readonly<Record<string, string>>): FakeWorkflowRun[] {
    return [...repo.runs.values()].filter((run) => {
      if (query.branch !== undefined && run.headBranch !== query.branch) return false
      if (query.event !== undefined && run.event !== query.event) return false
      if (
        query.status !== undefined &&
        run.status !== query.status &&
        run.conclusion !== query.status
      )
        return false
      if (query.actor !== undefined && run.author !== query.actor) return false
      return true
    })
  }

  private searchRoute(
    response: ServerResponse,
    type: string,
    query: Readonly<Record<string, string>>,
    baseHeaders: Readonly<Record<string, string>>,
  ): void {
    const q = query.q ?? ""
    const words = q
      .split(/\s+/)
      .filter((word) => word !== "" && !word.includes(":"))
      .map((word) => word.toLowerCase())
    const qualifiers = q
      .split(/\s+/)
      .filter((word) => word.includes(":"))
      .map((word) => word.split(":"))
    const qualifier = (name: string): string | undefined =>
      qualifiers.find(([key]) => key === name)?.[1]
    const repoQualifier = qualifier("repo")
    const isPr = qualifier("is") === "pr" || qualifier("type") === "pr"
    const isIssue = qualifier("is") === "issue" || qualifier("type") === "issue"
    const state = qualifier("state")
    const repoList = [...this.repos.values()].filter(
      (repo) => repoQualifier === undefined || this.fullName(repo) === repoQualifier,
    )
    const matches = (text: string) => words.every((word) => text.toLowerCase().includes(word))
    if (type === "repositories") {
      const items = repoList
        .filter((repo) => matches(`${repo.name} ${repo.description} ${repo.topics.join(" ")}`))
        .map((repo) => this.repoJson(repo))
      this.sendJson(response, { ...baseHeaders, "content-type": "application/json" }, 200, {
        total_count: items.length,
        incomplete_results: false,
        items,
      })
      return
    }
    if (type === "issues") {
      const items: Record<string, unknown>[] = []
      for (const repo of repoList) {
        for (const issue of repo.issues.values()) {
          if (isPr) continue
          if (state !== undefined && issue.state !== state) continue
          if (matches(`${issue.title} ${issue.body}`)) items.push(this.issueJson(repo, issue))
        }
        for (const pull of repo.pulls.values()) {
          if (isIssue) continue
          if (state !== undefined && pull.state !== state) continue
          if (matches(`${pull.title} ${pull.body}`)) items.push(this.pullIssueJson(repo, pull))
        }
      }
      items.sort((left, right) => compareIso(stringOf(right.updated_at), stringOf(left.updated_at)))
      this.sendJson(response, { ...baseHeaders, "content-type": "application/json" }, 200, {
        total_count: items.length,
        incomplete_results: false,
        items,
      })
      return
    }
    if (type === "code") {
      const items: Record<string, unknown>[] = []
      for (const repo of repoList) {
        for (const [path, file] of (
          this.repoTree(repo, repo.defaultBranch) ?? new Map()
        ).entries()) {
          if (matches(`${path} ${file.content.toString("utf8")}`)) {
            items.push({
              name: path.split("/").at(-1) ?? path,
              path,
              sha: file.sha,
              html_url: `https://github.com/${this.fullName(repo)}/blob/${repo.defaultBranch}/${path}`,
              repository: this.repoJson(repo),
            })
          }
        }
      }
      this.sendJson(response, { ...baseHeaders, "content-type": "application/json" }, 200, {
        total_count: items.length,
        incomplete_results: false,
        items,
      })
      return
    }
    const items: Record<string, unknown>[] = []
    for (const repo of repoList) {
      for (const commit of repo.commits.values()) {
        if (matches(commit.message)) {
          items.push({ ...this.commitListItem(repo, commit), repository: this.repoJson(repo) })
        }
      }
    }
    this.sendJson(response, { ...baseHeaders, "content-type": "application/json" }, 200, {
      total_count: items.length,
      incomplete_results: false,
      items,
    })
  }
}

export async function createFakeGitHub(): Promise<FakeGitHub> {
  const fake = new FakeGitHub()
  await fake.listen()
  return fake
}
