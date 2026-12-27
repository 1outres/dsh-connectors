import { z } from "zod"
import {
  BranchSchema,
  CommitListItemSchema,
  CommitSchema,
  ContentsEntrySchema,
  ContentsFileSchema,
  type GitHubBranch,
  type GitHubCommit,
  type GitHubCommitListItem,
  type GitHubContentsEntry,
  type GitHubContentsFile,
  type GitHubIssue,
  type GitHubIssueComment,
  type GitHubNotification,
  type GitHubPull,
  type GitHubPullFile,
  type GitHubRelease,
  type GitHubRepository,
  type GitHubReview,
  type GitHubReviewComment,
  type GitHubSearchCommit,
  type GitHubUser,
  type GitHubWorkflowJob,
  type GitHubWorkflowRun,
  IssueCommentSchema,
  IssueSchema,
  NotificationSchema,
  PullFileSchema,
  PullSchema,
  ReleaseSchema,
  RepositorySchema,
  ReviewCommentSchema,
  ReviewSchema,
  SearchCodeItemSchema,
  SearchCommitItemSchema,
  searchPageSchema,
  UserSchema,
  WorkflowJobSchema,
  WorkflowJobsPageSchema,
  WorkflowRunSchema,
  WorkflowRunsPageSchema,
} from "./answers"
import type { GitHubApi, GitHubCallOptions, GitHubReply, GitHubRequest } from "./api"
import { createGitHubApi } from "./api"
import { GitHubError } from "./failure"

export interface PageRequest {
  readonly limit: number
  readonly page: number
}

export interface PageResult<T> {
  readonly items: readonly T[]
  readonly hasNext: boolean
}

export interface SearchResult<T> {
  readonly items: readonly T[]
  readonly totalCount: number
  readonly incompleteResults: boolean
}

export interface IssueListRequest extends PageRequest {
  readonly state?: string
  readonly labels?: readonly string[]
  readonly assignee?: string
  readonly creator?: string
  readonly mentioned?: string
  readonly milestone?: string
  readonly since?: string
  readonly sort?: string
  readonly direction?: string
}

export interface IssueCreate {
  readonly title: string
  readonly body?: string
  readonly labels?: readonly string[]
  readonly assignees?: readonly string[]
}

export interface IssueUpdate {
  readonly title?: string
  readonly body?: string
  readonly state?: string
  readonly stateReason?: string
  readonly labels?: readonly string[]
  readonly assignees?: readonly string[]
}

export interface PullListRequest extends PageRequest {
  readonly state?: string
  readonly head?: string
  readonly base?: string
  readonly sort?: string
  readonly direction?: string
}

export interface PullCreate {
  readonly title: string
  readonly head: string
  readonly base: string
  readonly body?: string
  readonly draft?: boolean
}

export interface PullUpdate {
  readonly title?: string
  readonly body?: string
  readonly base?: string
  readonly state?: string
}

export interface ReviewCommentInput {
  readonly path: string
  readonly line: number
  readonly side?: string
  readonly startLine?: number
  readonly startSide?: string
  readonly body: string
}

export interface ReviewCreate {
  readonly event: "comment" | "approve" | "request_changes"
  readonly body?: string
  readonly comments?: readonly ReviewCommentInput[]
  readonly commitId: string
}

export interface MergeInput {
  readonly sha: string
  readonly mergeMethod?: string
  readonly commitTitle?: string
  readonly commitMessage?: string
}

export interface FileWrite {
  readonly message: string
  readonly content: string
  readonly branch: string
  readonly sha?: string
}

export interface FileDelete {
  readonly message: string
  readonly branch: string
  readonly sha: string
}

export interface ReleaseCreate {
  readonly tag: string
  readonly target?: string
  readonly name?: string
  readonly body?: string
  readonly draft?: boolean
  readonly prerelease?: boolean
  readonly generateNotes?: boolean
  readonly makeLatest?: string
}

export interface NotificationListRequest extends PageRequest {
  readonly all?: boolean
  readonly participating?: boolean
  readonly since?: string
  readonly before?: string
}

export interface NotificationPage {
  readonly items: readonly GitHubNotification[]
  readonly hasNext: boolean
  readonly headers: Readonly<Record<string, string>>
  readonly notModified: boolean
}

export interface ContentsUpdate {
  readonly content: { readonly path: string; readonly sha: string } | null
  readonly commit: { readonly sha: string; readonly htmlUrl?: string }
}

export interface BranchRef {
  readonly ref: string
  readonly sha: string
}

export interface MergeResult {
  readonly sha: string
  readonly merged: boolean
  readonly message: string
}

export interface GitHubClient {
  currentUser(signal: AbortSignal): Promise<GitHubUser>
  searchRepositories(
    query: string,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<SearchResult<GitHubRepository>>
  searchIssues(
    query: string,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<SearchResult<GitHubIssue>>
  searchCode(
    query: string,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<
    SearchResult<{
      readonly name: string
      readonly path: string
      readonly sha: string
      readonly htmlUrl: string
      readonly repository: GitHubRepository
    }>
  >
  searchCommits(
    query: string,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<SearchResult<GitHubSearchCommit>>
  repository(owner: string, repo: string, signal: AbortSignal): Promise<GitHubRepository>
  issues(
    owner: string,
    repo: string,
    request: IssueListRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubIssue>>
  issue(owner: string, repo: string, number: number, signal: AbortSignal): Promise<GitHubIssue>
  issueComments(
    owner: string,
    repo: string,
    number: number,
    request: { readonly since?: string } & PageRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubIssueComment>>
  issueComment(
    owner: string,
    repo: string,
    id: number,
    signal: AbortSignal,
  ): Promise<GitHubIssueComment>
  pullRequests(
    owner: string,
    repo: string,
    request: PullListRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubPull>>
  pullRequest(owner: string, repo: string, number: number, signal: AbortSignal): Promise<GitHubPull>
  pullRequestFiles(
    owner: string,
    repo: string,
    number: number,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubPullFile>>
  pullRequestReviews(
    owner: string,
    repo: string,
    number: number,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubReview>>
  pullRequestReviewComments(
    owner: string,
    repo: string,
    number: number,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubReviewComment>>
  commits(
    owner: string,
    repo: string,
    request: {
      readonly ref?: string
      readonly path?: string
      readonly author?: string
      readonly since?: string
      readonly until?: string
    } & PageRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubCommitListItem>>
  commit(owner: string, repo: string, sha: string, signal: AbortSignal): Promise<GitHubCommit>
  contents(
    owner: string,
    repo: string,
    path: string,
    ref: string | undefined,
    signal: AbortSignal,
  ): Promise<
    | { readonly kind: "file"; readonly file: GitHubContentsFile }
    | { readonly kind: "directory"; readonly entries: readonly GitHubContentsEntry[] }
  >
  branches(
    owner: string,
    repo: string,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubBranch>>
  branch(owner: string, repo: string, name: string, signal: AbortSignal): Promise<GitHubBranch>
  branchSha(owner: string, repo: string, ref: string, signal: AbortSignal): Promise<string>
  releases(
    owner: string,
    repo: string,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubRelease>>
  releaseByTag(
    owner: string,
    repo: string,
    tag: string,
    signal: AbortSignal,
  ): Promise<GitHubRelease>
  workflowRuns(
    owner: string,
    repo: string,
    request: {
      readonly workflow?: string
      readonly branch?: string
      readonly event?: string
      readonly status?: string
      readonly actor?: string
    } & PageRequest,
    signal: AbortSignal,
  ): Promise<PageResult<GitHubWorkflowRun>>
  workflowRun(
    owner: string,
    repo: string,
    runId: number,
    signal: AbortSignal,
  ): Promise<GitHubWorkflowRun>
  workflowRunJobs(
    owner: string,
    repo: string,
    runId: number,
    page: PageRequest,
    signal: AbortSignal,
  ): Promise<{ readonly items: readonly GitHubWorkflowJob[]; readonly totalCount: number }>
  workflowJob(
    owner: string,
    repo: string,
    jobId: number,
    signal: AbortSignal,
  ): Promise<GitHubWorkflowJob>
  jobLogsLocation(owner: string, repo: string, jobId: number, signal: AbortSignal): Promise<string>
  notifications(
    request: NotificationListRequest,
    conditional: { readonly ifModifiedSince?: string; readonly ifNoneMatch?: string } | undefined,
    signal: AbortSignal,
  ): Promise<NotificationPage>
  markNotificationsRead(
    threadId: number | undefined,
    lastReadAt: string | undefined,
    signal: AbortSignal,
  ): Promise<void>
  createIssue(
    owner: string,
    repo: string,
    input: IssueCreate,
    signal: AbortSignal,
  ): Promise<GitHubIssue>
  updateIssue(
    owner: string,
    repo: string,
    number: number,
    input: IssueUpdate,
    signal: AbortSignal,
  ): Promise<GitHubIssue>
  createPullRequest(
    owner: string,
    repo: string,
    input: PullCreate,
    signal: AbortSignal,
  ): Promise<GitHubPull>
  updatePullRequest(
    owner: string,
    repo: string,
    number: number,
    input: PullUpdate,
    signal: AbortSignal,
  ): Promise<GitHubPull>
  createComment(
    owner: string,
    repo: string,
    number: number,
    body: string,
    signal: AbortSignal,
  ): Promise<GitHubIssueComment>
  updateComment(
    owner: string,
    repo: string,
    id: number,
    body: string,
    signal: AbortSignal,
  ): Promise<GitHubIssueComment>
  deleteComment(owner: string, repo: string, id: number, signal: AbortSignal): Promise<void>
  createReview(
    owner: string,
    repo: string,
    number: number,
    input: ReviewCreate,
    signal: AbortSignal,
  ): Promise<GitHubReview>
  mergePullRequest(
    owner: string,
    repo: string,
    number: number,
    input: MergeInput,
    signal: AbortSignal,
  ): Promise<MergeResult>
  createBranch(
    owner: string,
    repo: string,
    name: string,
    sha: string,
    signal: AbortSignal,
  ): Promise<BranchRef>
  writeFile(
    owner: string,
    repo: string,
    path: string,
    input: FileWrite,
    signal: AbortSignal,
  ): Promise<ContentsUpdate>
  deleteFile(
    owner: string,
    repo: string,
    path: string,
    input: FileDelete,
    signal: AbortSignal,
  ): Promise<ContentsUpdate>
  createRelease(
    owner: string,
    repo: string,
    input: ReleaseCreate,
    signal: AbortSignal,
  ): Promise<GitHubRelease>
  rerunWorkflow(
    owner: string,
    repo: string,
    runId: number,
    failedOnly: boolean,
    signal: AbortSignal,
  ): Promise<void>
}

interface GitHubAnswer {
  readonly value: unknown
  readonly headers: Readonly<Record<string, string>>
}

const seg = (value: string | number): string => encodeURIComponent(String(value))

const repoPath = (owner: string, repo: string, suffix: string): string =>
  `/repos/${seg(owner)}/${seg(repo)}${suffix}`

const pathOf = (path: string): string =>
  path === ""
    ? ""
    : path
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/")

const queryOf = (
  fields: Readonly<Record<string, string | number | boolean | undefined>>,
): Record<string, string> => {
  const query: Record<string, string> = {}
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) query[key] = String(value)
  }
  return query
}

const pageQuery = (page: PageRequest) => queryOf({ per_page: page.limit, page: page.page })

const linkHasNext = (headers: Readonly<Record<string, string>>): boolean =>
  headers.link?.includes('rel="next"') === true

function parsed<S extends z.ZodType>(path: string, schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const [issue] = result.error.issues
  const where = issue === undefined || issue.path.length === 0 ? "" : `${issue.path.join(".")}: `
  throw new GitHubError({
    kind: "unexpected",
    path,
    problem: `${where}${issue?.code ?? "invalid"}`,
  })
}

function replyValue(path: string, reply: GitHubReply): unknown {
  switch (reply.kind) {
    case "json":
      return reply.value
    case "empty":
      return null
    case "redirect":
      throw new GitHubError({
        kind: "redirected",
        status: reply.status,
        ...(reply.location === undefined ? {} : { location: reply.location }),
      })
    case "not-modified":
      throw new GitHubError({
        kind: "unexpected",
        path,
        problem: "it answered not modified",
      })
  }
}

function replyHeaders(reply: GitHubReply): Readonly<Record<string, string>> {
  return reply.headers
}

async function callOf(
  api: GitHubApi,
  request: GitHubRequest,
  signal: AbortSignal,
  options?: GitHubCallOptions,
): Promise<GitHubAnswer> {
  const reply = await api.call(request, signal, options)
  return { value: replyValue(request.path, reply), headers: replyHeaders(reply) }
}

async function listOf<T extends z.ZodType>(
  api: GitHubApi,
  path: string,
  query: Readonly<Record<string, string>>,
  schema: T,
  signal: AbortSignal,
): Promise<PageResult<z.infer<T>>> {
  const answer = await callOf(api, { method: "GET", path, query }, signal)
  const items = parsed(path, z.array(schema), answer.value)
  return { items, hasNext: linkHasNext(answer.headers) }
}

async function searchOf<T extends z.ZodType>(
  api: GitHubApi,
  path: string,
  query: string,
  page: PageRequest,
  schema: T,
  signal: AbortSignal,
): Promise<SearchResult<z.infer<T>>> {
  const answer = await callOf(
    api,
    { method: "GET", path, query: queryOf({ q: query, ...pageQuery(page) }) },
    signal,
  )
  const result = parsed(path, searchPageSchema(schema), answer.value)
  return {
    items: result.items,
    totalCount: result.total_count,
    incompleteResults: result.incomplete_results === true,
  }
}

export function createGitHubClient(api: GitHubApi): GitHubClient {
  const findOne = async <T extends z.ZodType>(
    path: string,
    schema: T,
    signal: AbortSignal,
  ): Promise<z.infer<T>> => {
    const answer = await callOf(api, { method: "GET", path }, signal)
    return parsed(path, schema, answer.value)
  }
  const pullOf = async (
    owner: string,
    repo: string,
    number: number,
    signal: AbortSignal,
  ): Promise<GitHubPull> => {
    const path = repoPath(owner, repo, `/pulls/${number}`)
    const answer = await callOf(api, { method: "GET", path }, signal)
    return parsed(path, PullSchema, answer.value)
  }
  const issueOf = async (
    owner: string,
    repo: string,
    number: number,
    signal: AbortSignal,
  ): Promise<GitHubIssue> => {
    const path = repoPath(owner, repo, `/issues/${number}`)
    const answer = await callOf(api, { method: "GET", path }, signal)
    return parsed(path, IssueSchema, answer.value)
  }
  const branchShaOf = async (
    owner: string,
    repo: string,
    ref: string,
    signal: AbortSignal,
  ): Promise<string> => {
    const path = repoPath(owner, repo, "/commits")
    const answer = await callOf(
      api,
      { method: "GET", path, query: queryOf({ sha: ref, per_page: 1 }) },
      signal,
    )
    const commits = parsed(path, z.array(CommitListItemSchema), answer.value)
    const first = commits[0]
    if (first === undefined) throw new Error(`GitHub has no commits for ${ref}`)
    return first.sha
  }
  return {
    async currentUser(signal) {
      return findOne("/user", UserSchema, signal)
    },
    searchRepositories(query, page, signal) {
      return searchOf(api, "/search/repositories", query, page, RepositorySchema, signal)
    },
    async searchIssues(query, page, signal) {
      return searchOf(api, "/search/issues", query, page, IssueSchema, signal)
    },
    async searchCode(query, page, signal) {
      const found = await searchOf(api, "/search/code", query, page, SearchCodeItemSchema, signal)
      return {
        items: found.items.map((item) => ({
          name: item.name,
          path: item.path,
          sha: item.sha,
          htmlUrl: item.html_url,
          repository: item.repository,
        })),
        totalCount: found.totalCount,
        incompleteResults: found.incompleteResults,
      }
    },
    async searchCommits(query, page, signal) {
      const found = await searchOf(
        api,
        "/search/commits",
        query,
        page,
        SearchCommitItemSchema,
        signal,
      )
      return {
        items: found.items,
        totalCount: found.totalCount,
        incompleteResults: found.incompleteResults,
      }
    },
    async repository(owner, repo, signal) {
      return findOne(repoPath(owner, repo, ""), RepositorySchema, signal)
    },
    async issues(owner, repo, request, signal) {
      const path = repoPath(owner, repo, "/issues")
      return listOf(
        api,
        path,
        queryOf({
          state: request.state,
          labels: request.labels === undefined ? undefined : request.labels.join(","),
          assignee: request.assignee,
          creator: request.creator,
          mentioned: request.mentioned,
          milestone: request.milestone,
          since: request.since,
          sort: request.sort,
          direction: request.direction,
          ...pageQuery(request),
        }),
        IssueSchema,
        signal,
      )
    },
    issue: issueOf,
    async issueComments(owner, repo, number, request, signal) {
      const path = repoPath(owner, repo, `/issues/${number}/comments`)
      return listOf(
        api,
        path,
        queryOf({ since: request.since, ...pageQuery(request) }),
        IssueCommentSchema,
        signal,
      )
    },
    async issueComment(owner, repo, id, signal) {
      return findOne(repoPath(owner, repo, `/issues/comments/${id}`), IssueCommentSchema, signal)
    },
    async pullRequests(owner, repo, request, signal) {
      const path = repoPath(owner, repo, "/pulls")
      return listOf(
        api,
        path,
        queryOf({
          state: request.state,
          head: request.head,
          base: request.base,
          sort: request.sort,
          direction: request.direction,
          ...pageQuery(request),
        }),
        PullSchema,
        signal,
      )
    },
    pullRequest: pullOf,
    async pullRequestFiles(owner, repo, number, page, signal) {
      const path = repoPath(owner, repo, `/pulls/${number}/files`)
      return listOf(api, path, queryOf(pageQuery(page)), PullFileSchema, signal)
    },
    async pullRequestReviews(owner, repo, number, page, signal) {
      const path = repoPath(owner, repo, `/pulls/${number}/reviews`)
      return listOf(api, path, queryOf(pageQuery(page)), ReviewSchema, signal)
    },
    async pullRequestReviewComments(owner, repo, number, page, signal) {
      const path = repoPath(owner, repo, `/pulls/${number}/comments`)
      return listOf(api, path, queryOf(pageQuery(page)), ReviewCommentSchema, signal)
    },
    async commits(owner, repo, request, signal) {
      const path = repoPath(owner, repo, "/commits")
      return listOf(
        api,
        path,
        queryOf({
          sha: request.ref,
          path: request.path,
          author: request.author,
          since: request.since,
          until: request.until,
          ...pageQuery(request),
        }),
        CommitListItemSchema,
        signal,
      )
    },
    commit(owner, repo, sha, signal) {
      return findOne(repoPath(owner, repo, `/commits/${seg(sha)}`), CommitSchema, signal)
    },
    async contents(owner, repo, path, ref, signal) {
      const suffix = path === "" ? "/contents" : `/contents/${pathOf(path)}`
      const answer = await callOf(
        api,
        {
          method: "GET",
          path: repoPath(owner, repo, suffix),
          query: queryOf({ ref }),
        },
        signal,
      )
      if (Array.isArray(answer.value)) {
        return {
          kind: "directory",
          entries: parsed(
            repoPath(owner, repo, suffix),
            z.array(ContentsEntrySchema),
            answer.value,
          ),
        }
      }
      return {
        kind: "file",
        file: parsed(repoPath(owner, repo, suffix), ContentsFileSchema, answer.value),
      }
    },
    async branches(owner, repo, page, signal) {
      const path = repoPath(owner, repo, "/branches")
      return listOf(api, path, queryOf(pageQuery(page)), BranchSchema, signal)
    },
    branch(owner, repo, name, signal) {
      return findOne(repoPath(owner, repo, `/branches/${seg(name)}`), BranchSchema, signal)
    },
    async releases(owner, repo, page, signal) {
      const path = repoPath(owner, repo, "/releases")
      return listOf(api, path, queryOf(pageQuery(page)), ReleaseSchema, signal)
    },
    releaseByTag(owner, repo, tag, signal) {
      return findOne(repoPath(owner, repo, `/releases/tags/${seg(tag)}`), ReleaseSchema, signal)
    },
    async workflowRuns(owner, repo, request, signal) {
      const path =
        request.workflow === undefined
          ? repoPath(owner, repo, "/actions/runs")
          : repoPath(owner, repo, `/actions/workflows/${seg(request.workflow)}/runs`)
      const answer = await callOf(
        api,
        {
          method: "GET",
          path,
          query: queryOf({
            branch: request.branch,
            event: request.event,
            status: request.status,
            actor: request.actor,
            ...pageQuery(request),
          }),
        },
        signal,
      )
      const result = parsed(path, WorkflowRunsPageSchema, answer.value)
      return { items: result.workflow_runs, hasNext: linkHasNext(answer.headers) }
    },
    async workflowRun(owner, repo, runId, signal) {
      return findOne(repoPath(owner, repo, `/actions/runs/${runId}`), WorkflowRunSchema, signal)
    },
    async workflowRunJobs(owner, repo, runId, page, signal) {
      const path = repoPath(owner, repo, `/actions/runs/${runId}/jobs`)
      const answer = await callOf(
        api,
        { method: "GET", path, query: queryOf(pageQuery(page)) },
        signal,
      )
      const result = parsed(path, WorkflowJobsPageSchema, answer.value)
      return { items: result.jobs, totalCount: result.total_count }
    },
    workflowJob(owner, repo, jobId, signal) {
      return findOne(repoPath(owner, repo, `/actions/jobs/${jobId}`), WorkflowJobSchema, signal)
    },
    async jobLogsLocation(owner, repo, jobId, signal) {
      const path = repoPath(owner, repo, `/actions/jobs/${jobId}/logs`)
      const reply = await api.call({ method: "GET", path }, signal, { expectRedirect: true })
      if (reply.kind === "redirect" && reply.location !== undefined && reply.location !== "") {
        return reply.location
      }
      throw new GitHubError({
        kind: "unexpected",
        path,
        problem: "it did not redirect to the job log",
      })
    },
    async notifications(request, conditional, signal) {
      const path = "/notifications"
      const headers: Record<string, string> = {}
      if (conditional?.ifModifiedSince !== undefined) {
        headers["if-modified-since"] = conditional.ifModifiedSince
      }
      if (conditional?.ifNoneMatch !== undefined) {
        headers["if-none-match"] = conditional.ifNoneMatch
      }
      const reply = await api.call(
        {
          method: "GET",
          path,
          query: queryOf({
            all: request.all === true ? "true" : undefined,
            participating: request.participating === true ? "true" : undefined,
            since: request.since,
            before: request.before,
            ...pageQuery(request),
          }),
          ...(Object.keys(headers).length === 0 ? {} : { headers }),
        },
        signal,
        { notifications: true },
      )
      if (reply.kind === "not-modified") {
        return { items: [], hasNext: false, headers: reply.headers, notModified: true }
      }
      const value = replyValue(path, reply)
      const items = parsed(path, z.array(NotificationSchema), value)
      return {
        items,
        hasNext: linkHasNext(replyHeaders(reply)),
        headers: replyHeaders(reply),
        notModified: false,
      }
    },
    async markNotificationsRead(threadId, lastReadAt, signal) {
      if (threadId !== undefined) {
        await callOf(api, { method: "PATCH", path: `/notifications/threads/${threadId}` }, signal, {
          notifications: true,
        })
        return
      }
      await callOf(
        api,
        {
          method: "PUT",
          path: "/notifications",
          ...(lastReadAt === undefined ? {} : { body: { last_read_at: lastReadAt } }),
        },
        signal,
        { notifications: true },
      )
    },
    async createIssue(owner, repo, input, signal) {
      const path = repoPath(owner, repo, "/issues")
      const answer = await callOf(
        api,
        {
          method: "POST",
          path,
          body: {
            title: input.title,
            ...(input.body === undefined ? {} : { body: input.body }),
            ...(input.labels === undefined ? {} : { labels: [...input.labels] }),
            ...(input.assignees === undefined ? {} : { assignees: [...input.assignees] }),
          },
        },
        signal,
      )
      return parsed(path, IssueSchema, answer.value)
    },
    async updateIssue(owner, repo, number, input, signal) {
      const path = repoPath(owner, repo, `/issues/${number}`)
      const answer = await callOf(
        api,
        {
          method: "PATCH",
          path,
          body: {
            ...(input.title === undefined ? {} : { title: input.title }),
            ...(input.body === undefined ? {} : { body: input.body }),
            ...(input.state === undefined ? {} : { state: input.state }),
            ...(input.stateReason === undefined ? {} : { state_reason: input.stateReason }),
            ...(input.labels === undefined ? {} : { labels: [...input.labels] }),
            ...(input.assignees === undefined ? {} : { assignees: [...input.assignees] }),
          },
        },
        signal,
      )
      return parsed(path, IssueSchema, answer.value)
    },
    async createPullRequest(owner, repo, input, signal) {
      const path = repoPath(owner, repo, "/pulls")
      const answer = await callOf(
        api,
        {
          method: "POST",
          path,
          body: {
            title: input.title,
            head: input.head,
            base: input.base,
            ...(input.body === undefined ? {} : { body: input.body }),
            ...(input.draft === undefined ? {} : { draft: input.draft }),
          },
        },
        signal,
      )
      return parsed(path, PullSchema, answer.value)
    },
    async updatePullRequest(owner, repo, number, input, signal) {
      const path = repoPath(owner, repo, `/pulls/${number}`)
      const answer = await callOf(
        api,
        {
          method: "PATCH",
          path,
          body: {
            ...(input.title === undefined ? {} : { title: input.title }),
            ...(input.body === undefined ? {} : { body: input.body }),
            ...(input.base === undefined ? {} : { base: input.base }),
            ...(input.state === undefined ? {} : { state: input.state }),
          },
        },
        signal,
      )
      return parsed(path, PullSchema, answer.value)
    },
    async createComment(owner, repo, number, body, signal) {
      const path = repoPath(owner, repo, `/issues/${number}/comments`)
      const answer = await callOf(api, { method: "POST", path, body: { body } }, signal)
      return parsed(path, IssueCommentSchema, answer.value)
    },
    async updateComment(owner, repo, id, body, signal) {
      const path = repoPath(owner, repo, `/issues/comments/${id}`)
      const answer = await callOf(api, { method: "PATCH", path, body: { body } }, signal)
      return parsed(path, IssueCommentSchema, answer.value)
    },
    async deleteComment(owner, repo, id, signal) {
      await callOf(
        api,
        { method: "DELETE", path: repoPath(owner, repo, `/issues/comments/${id}`) },
        signal,
      )
    },
    async createReview(owner, repo, number, input, signal) {
      const path = repoPath(owner, repo, `/pulls/${number}/reviews`)
      const event =
        input.event === "approve"
          ? "APPROVE"
          : input.event === "request_changes"
            ? "REQUEST_CHANGES"
            : "COMMENT"
      const answer = await callOf(
        api,
        {
          method: "POST",
          path,
          body: {
            event,
            commit_id: input.commitId,
            ...(input.body === undefined ? {} : { body: input.body }),
            ...(input.comments === undefined
              ? {}
              : {
                  comments: input.comments.map((comment) => ({
                    path: comment.path,
                    line: comment.line,
                    ...(comment.side === undefined ? {} : { side: comment.side }),
                    ...(comment.startLine === undefined ? {} : { start_line: comment.startLine }),
                    ...(comment.startSide === undefined ? {} : { start_side: comment.startSide }),
                    body: comment.body,
                  })),
                }),
          },
        },
        signal,
      )
      return parsed(path, ReviewSchema, answer.value)
    },
    async mergePullRequest(owner, repo, number, input, signal) {
      const path = repoPath(owner, repo, `/pulls/${number}/merge`)
      const answer = await callOf(
        api,
        {
          method: "PUT",
          path,
          body: {
            sha: input.sha,
            ...(input.mergeMethod === undefined ? {} : { merge_method: input.mergeMethod }),
            ...(input.commitTitle === undefined ? {} : { commit_title: input.commitTitle }),
            ...(input.commitMessage === undefined ? {} : { commit_message: input.commitMessage }),
          },
        },
        signal,
      )
      const result = parsed(
        path,
        z.object({ sha: z.string(), merged: z.boolean(), message: z.string() }).strip(),
        answer.value,
      )
      return { sha: result.sha, merged: result.merged, message: result.message }
    },
    async createBranch(owner, repo, name, sha, signal) {
      const path = repoPath(owner, repo, "/git/refs")
      const answer = await callOf(
        api,
        {
          method: "POST",
          path,
          body: { ref: `refs/heads/${name}`, sha },
        },
        signal,
      )
      const result = parsed(
        path,
        z.object({ ref: z.string(), object: z.object({ sha: z.string() }).strip() }).strip(),
        answer.value,
      )
      return { ref: result.ref, sha: result.object.sha }
    },
    async writeFile(owner, repo, path, input, signal) {
      const target = repoPath(owner, repo, `/contents/${pathOf(path)}`)
      const answer = await callOf(
        api,
        {
          method: "PUT",
          path: target,
          body: {
            message: input.message,
            content: Buffer.from(input.content, "utf8").toString("base64"),
            branch: input.branch,
            ...(input.sha === undefined ? {} : { sha: input.sha }),
          },
        },
        signal,
      )
      return contentsUpdateOf(target, answer.value)
    },
    async deleteFile(owner, repo, path, input, signal) {
      const target = repoPath(owner, repo, `/contents/${pathOf(path)}`)
      const answer = await callOf(
        api,
        {
          method: "DELETE",
          path: target,
          body: {
            message: input.message,
            sha: input.sha,
            branch: input.branch,
          },
        },
        signal,
      )
      return contentsUpdateOf(target, answer.value)
    },
    async createRelease(owner, repo, input, signal) {
      const path = repoPath(owner, repo, "/releases")
      const answer = await callOf(
        api,
        {
          method: "POST",
          path,
          body: {
            tag_name: input.tag,
            ...(input.target === undefined ? {} : { target_commitish: input.target }),
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.body === undefined ? {} : { body: input.body }),
            ...(input.draft === undefined ? {} : { draft: input.draft }),
            ...(input.prerelease === undefined ? {} : { prerelease: input.prerelease }),
            ...(input.generateNotes === undefined
              ? {}
              : { generate_release_notes: input.generateNotes }),
            ...(input.makeLatest === undefined ? {} : { make_latest: input.makeLatest }),
          },
        },
        signal,
      )
      return parsed(path, ReleaseSchema, answer.value)
    },
    async rerunWorkflow(owner, repo, runId, failedOnly, signal) {
      const path = repoPath(
        owner,
        repo,
        failedOnly ? `/actions/runs/${runId}/rerun-failed-jobs` : `/actions/runs/${runId}/rerun`,
      )
      await callOf(api, { method: "POST", path }, signal)
    },
    branchSha: branchShaOf,
  }
}

function contentsUpdateOf(path: string, value: unknown): ContentsUpdate {
  const result = parsed(
    path,
    z
      .object({
        content: z.object({ path: z.string(), sha: z.string() }).strip().nullable().optional(),
        commit: z.object({ sha: z.string(), html_url: z.string().optional() }).strip(),
      })
      .strip(),
    value,
  )
  return {
    content:
      result.content === undefined || result.content === null
        ? null
        : { path: result.content.path, sha: result.content.sha },
    commit: {
      sha: result.commit.sha,
      ...(result.commit.html_url === undefined ? {} : { htmlUrl: result.commit.html_url }),
    },
  }
}

export function createGitHubClientFromHttp(http: Parameters<typeof createGitHubApi>[0]) {
  return createGitHubClient(createGitHubApi(http))
}

export type { GitHubApi }
