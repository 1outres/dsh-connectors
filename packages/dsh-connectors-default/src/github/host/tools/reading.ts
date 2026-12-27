import type { ConnectorTool, ToolResult } from "@loutres/dsh-connectors/contract"
import { oneLine, untrusted } from "../../../mail/library"
import { accessOf, type GitHubAccess } from "../access"
import {
  branchData,
  branchLine,
  commentData,
  commentLine,
  commitData,
  commitFilesData,
  commitLine,
  contentsEntryData,
  contentsEntryLine,
  issueData,
  issueLine,
  jobData,
  jobLine,
  notificationData,
  notificationLine,
  pullData,
  pullFileData,
  pullFileLine,
  pullLine,
  releaseData,
  releaseLine,
  repoData,
  repoLine,
  reviewCommentData,
  reviewCommentLine,
  reviewData,
  reviewLine,
  runData,
  runLine,
} from "../model/present"
import {
  checkedPath,
  DOCUMENT_RESULT_CHARS,
  fittedBody,
  LIST_RESULT_CHARS,
  LOG_RESULT_CHARS,
  moreText,
  pageOf,
  paginationData,
  positive,
  userLogin,
} from "../model/text"
import {
  issueNumberFromUrl,
  numberParameter,
  pageParameters,
  repoArgs,
  repositoryParameter,
  textOffsetParameter,
  tool,
  UNTRUSTED,
} from "./kit"

const MAX_FILE_BYTES = 1_048_576
const MAX_LOG_BYTES = 4 * 1024 * 1024

function listText(
  label: string,
  lines: readonly string[],
  empty: string,
  page: { readonly page: number },
  hasNext: boolean,
): string {
  if (lines.length === 0) return empty
  const more = moreText(page, hasNext)
  return `${untrusted(label, lines.join("\n"))}${more === "" ? "" : `\n${more}`}`
}

function decodeText(bytes: Uint8Array): string | undefined {
  if (bytes.includes(0)) return undefined
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return undefined
  }
}

function fileHeader(file: {
  readonly path: string
  readonly sha: string
  readonly size: number
  readonly html_url?: string | null
}): string {
  return [
    `File: ${file.path}`,
    `Size: ${file.size} bytes`,
    `SHA: ${file.sha}`,
    ...(file.html_url === null || file.html_url === undefined ? [] : [`URL: ${file.html_url}`]),
  ].join("\n")
}

function documentText(
  label: string,
  header: string,
  body: string,
  offset: number,
  again: (next: number) => string,
): { readonly text: string; readonly shown: number } {
  if (body === "") return { text: `${header}\nNo text.`, shown: 0 }
  const fitted = fittedBody(label, body, offset, DOCUMENT_RESULT_CHARS - header.length - 4, again)
  return { text: `${header}\n${fitted.text}`, shown: fitted.shown }
}

function issueHeader(issue: ReturnType<typeof issueData>): string {
  const data = issue
  return [
    `Issue #${String(data.number)}: ${oneLine(String(data.title))}`,
    `Repository: ${String(data.htmlUrl).replace(/\/issues\/\d+$/, "")}`,
    `State: ${String(data.state)}${data.stateReason === null ? "" : ` (${String(data.stateReason)})`}`,
    `Author: ${data.author === null ? "unknown" : String((data.author as { readonly login: string }).login)}`,
    ...(Array.isArray(data.labels) && data.labels.length > 0
      ? [`Labels: ${data.labels.join(", ")}`]
      : []),
    ...(Array.isArray(data.assignees) && data.assignees.length > 0
      ? [`Assignees: ${data.assignees.join(", ")}`]
      : []),
    `Comments: ${String(data.comments)}`,
    `Locked: ${data.locked === true ? "yes" : "no"}`,
    `Created: ${String(data.createdAt)}`,
    `Updated: ${String(data.updatedAt)}`,
    `URL: ${String(data.htmlUrl)}`,
    ...(data.pullRequest === true
      ? ["This is a pull request. Read its details with github_get_pull_request."]
      : []),
  ].join("\n")
}

function pullHeader(pull: ReturnType<typeof pullData>, repository: string): string {
  const head = pull.head as { readonly ref: string; readonly sha: string }
  const base = pull.base as { readonly ref: string; readonly sha: string }
  const mergeable =
    pull.mergeable === null
      ? "unknown (GitHub is still computing it)"
      : pull.mergeable === true
        ? "yes"
        : "no"
  return [
    `Pull request #${String(pull.number)}: ${oneLine(String(pull.title))}`,
    `Repository: ${repository}`,
    `State: ${String(pull.state)}${pull.draft === true ? " (draft)" : ""}${pull.merged === true ? " (merged)" : ""}`,
    `Mergeable: ${mergeable}`,
    `Head: ${head.ref} (${head.sha})`,
    `Base: ${base.ref} (${base.sha})`,
    `Author: ${pull.author === null ? "unknown" : String((pull.author as { readonly login: string }).login)}`,
    ...(Array.isArray(pull.labels) && pull.labels.length > 0
      ? [`Labels: ${pull.labels.join(", ")}`]
      : []),
    ...(Array.isArray(pull.assignees) && pull.assignees.length > 0
      ? [`Assignees: ${pull.assignees.join(", ")}`]
      : []),
    ...(pull.changedFiles === null
      ? []
      : [
          `Changes: ${String(pull.changedFiles)} files, +${String(pull.additions)} -${String(pull.deletions)}, ${String(pull.commits)} commits`,
        ]),
    `Created: ${String(pull.createdAt)}`,
    `Updated: ${String(pull.updatedAt)}`,
    ...(pull.mergedAt === null ? [] : [`Merged: ${String(pull.mergedAt)}`]),
    `URL: ${String(pull.htmlUrl)}`,
  ].join("\n")
}

function releaseHeader(release: ReturnType<typeof releaseData>): string {
  return [
    `Release: ${String(release.tag)}${release.name === null ? "" : ` (${oneLine(String(release.name))})`}`,
    `Author: ${release.author === null ? "unknown" : String((release.author as { readonly login: string }).login)}`,
    `Draft: ${release.draft === true ? "yes" : "no"}`,
    `Prerelease: ${release.prerelease === true ? "yes" : "no"}`,
    `Created: ${String(release.createdAt)}`,
    ...(release.publishedAt === null ? [] : [`Published: ${String(release.publishedAt)}`]),
    `URL: ${String(release.htmlUrl)}`,
  ].join("\n")
}

export function readingTools(): ConnectorTool<GitHubAccess, undefined>[] {
  return [
    tool({
      name: "search",
      description: `Search GitHub repositories, issues, code or commits. Issues search includes pull requests; add is:issue or is:pr to the query. Results are limited to 1,000. ${UNTRUSTED}`,
      parameters: {
        type: {
          type: "string",
          required: true,
          enum: ["repositories", "issues", "code", "commits"],
          description: "What to search.",
        },
        query: { type: "string", required: true, description: "The GitHub search query." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Search GitHub?",
        fields: [
          { label: "Type", value: args.type },
          { label: "Query", value: args.query },
        ],
      }),
      async execute(args, run): Promise<ToolResult> {
        const access = accessOf(run)
        const page = pageOf(args)
        if (page.page > 10) throw new Error("page must be 10 or less for GitHub search")
        const next = page.page * page.limit < 1000
        if (args.type === "repositories") {
          const found = await access.client.searchRepositories(args.query, page, run.signal)
          return {
            text: `${listText(
              "GitHub repository search results",
              found.items.map(repoLine),
              "No repositories found.",
              page,
              next && found.items.length === page.limit,
            )}${found.incompleteResults ? "\nGitHub marked these results as incomplete." : ""}`,
            data: {
              repositories: found.items.map(repoData),
              totalCount: found.totalCount,
              incompleteResults: found.incompleteResults,
              pagination: paginationData(page, next && found.items.length === page.limit),
            },
          }
        }
        if (args.type === "issues") {
          const found = await access.client.searchIssues(args.query, page, run.signal)
          return {
            text: `${listText(
              "GitHub issue search results",
              found.items.map(issueLine),
              "No issues found.",
              page,
              next && found.items.length === page.limit,
            )}${found.incompleteResults ? "\nGitHub marked these results as incomplete." : ""}`,
            data: {
              issues: found.items.map(issueData),
              totalCount: found.totalCount,
              incompleteResults: found.incompleteResults,
              pagination: paginationData(page, next && found.items.length === page.limit),
            },
          }
        }
        if (args.type === "code") {
          const found = await access.client.searchCode(args.query, page, run.signal)
          return {
            text: `${listText(
              "GitHub code search results",
              found.items.map((item) =>
                [item.path, item.repository.full_name, item.htmlUrl].join(" · "),
              ),
              "No code found.",
              page,
              next && found.items.length === page.limit,
            )}${found.incompleteResults ? "\nGitHub marked these results as incomplete." : ""}`,
            data: {
              code: found.items.map((item) => ({
                name: item.name,
                path: item.path,
                sha: item.sha,
                htmlUrl: item.htmlUrl,
                repository: repoData(item.repository),
              })),
              totalCount: found.totalCount,
              incompleteResults: found.incompleteResults,
              pagination: paginationData(page, next && found.items.length === page.limit),
            },
          }
        }
        const found = await access.client.searchCommits(args.query, page, run.signal)
        return {
          text: `${listText(
            "GitHub commit search results",
            found.items.map((item) => `${item.repository.full_name} · ${commitLine(item)}`),
            "No commits found.",
            page,
            next && found.items.length === page.limit,
          )}${found.incompleteResults ? "\nGitHub marked these results as incomplete." : ""}`,
          data: {
            commits: found.items.map((item) => ({
              sha: item.sha,
              message: item.commit.message,
              author: item.author?.login ?? null,
              date: item.commit.author.date,
              repository: item.repository.full_name,
              htmlUrl: item.html_url,
            })),
            totalCount: found.totalCount,
            incompleteResults: found.incompleteResults,
            pagination: paginationData(page, next && found.items.length === page.limit),
          },
        }
      },
    }),
    tool({
      name: "get_repository",
      description: `Read one GitHub repository: its visibility, default branch, archive state, description and topics. ${UNTRUSTED}`,
      parameters: { repository: repositoryParameter },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this GitHub repository?",
        fields: [{ label: "Repository", value: args.repository }],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const repository = await accessOf(run).client.repository(owner, repo, run.signal)
        return {
          text: [
            `Repository: ${repository.full_name}`,
            `Visibility: ${repository.visibility ?? (repository.private ? "private" : "public")}`,
            `Default branch: ${repository.default_branch}`,
            `Archived: ${repository.archived ? "yes" : "no"}`,
            ...(repository.description === null || repository.description === undefined
              ? []
              : [`Description: ${oneLine(repository.description)}`]),
            ...(repository.topics === undefined || repository.topics.length === 0
              ? []
              : [`Topics: ${repository.topics.join(", ")}`]),
            `URL: ${repository.html_url}`,
          ].join("\n"),
          data: { repository: repoData(repository) },
        }
      },
    }),
    tool({
      name: "list_issues",
      description: `List GitHub issues in a repository, newest change first unless sort says otherwise. Pull requests are included too; add is:issue to a search to leave them out. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        state: {
          type: "string",
          enum: ["open", "closed", "all"],
          description: "Which issues to list; default open.",
        },
        labels: {
          type: "array",
          items: { type: "string" },
          description: "Only issues with all these labels.",
        },
        assignee: { type: "string", description: "A login, none or *. " },
        creator: { type: "string", description: "Only issues by this login." },
        mentioned: { type: "string", description: "Only issues that mention this login." },
        milestone: { type: "string", description: "A milestone number, none or *." },
        since: { type: "string", description: "Only issues changed on or after this time." },
        sort: {
          type: "string",
          enum: ["created", "updated", "comments"],
          description: "Sort key.",
        },
        direction: { type: "string", enum: ["asc", "desc"], description: "Sort direction." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List GitHub issues?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "State", value: args.state ?? "open" },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.issues(
          owner,
          repo,
          {
            ...(args.state === undefined ? {} : { state: args.state }),
            ...(args.labels === undefined ? {} : { labels: args.labels }),
            ...(args.assignee === undefined ? {} : { assignee: args.assignee }),
            ...(args.creator === undefined ? {} : { creator: args.creator }),
            ...(args.mentioned === undefined ? {} : { mentioned: args.mentioned }),
            ...(args.milestone === undefined ? {} : { milestone: args.milestone }),
            ...(args.since === undefined ? {} : { since: args.since }),
            ...(args.sort === undefined ? {} : { sort: args.sort }),
            ...(args.direction === undefined ? {} : { direction: args.direction }),
            ...page,
          },
          run.signal,
        )
        return {
          text: listText(
            "GitHub issues",
            found.items.map(issueLine),
            "No issues.",
            page,
            found.hasNext,
          ),
          data: {
            issues: found.items.map(issueData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "get_issue",
      description: `Read one GitHub issue: its fields, body and labels. A long body comes in parts: call again with the offset it gives. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        offset: textOffsetParameter,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this GitHub issue?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Issue", value: String(args.number) },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const issue = await access.client.issue(
          owner,
          repo,
          positive(args.number, "number"),
          run.signal,
        )
        const data = issueData(issue)
        const header = issueHeader(data)
        const body = issue.body ?? ""
        const offset = args.offset ?? 0
        const view = documentText(
          `GitHub issue #${issue.number}`,
          header,
          body,
          offset,
          (next) => `call github_get_issue again with offset ${next}`,
        )
        return {
          text: view.text,
          data: {
            issue: data,
            text: { offset, shown: view.shown, total: body.length },
          },
        }
      },
    }),
    tool({
      name: "list_comments",
      description: `List the comments on a GitHub issue or pull request. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        since: { type: "string", description: "Only comments changed on or after this time." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List these GitHub comments?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Number", value: String(args.number) },
        ],
      }),
      async execute(args, run): Promise<ToolResult> {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.issueComments(
          owner,
          repo,
          positive(args.number, "number"),
          {
            ...(args.since === undefined ? {} : { since: args.since }),
            ...page,
          },
          run.signal,
        )
        return {
          text: listText(
            "GitHub comments",
            found.items.map(commentLine),
            "No comments.",
            page,
            found.hasNext,
          ),
          data: {
            comments: found.items.map(commentData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "get_comment",
      description: `Read one comment on a GitHub issue or pull request. A long body comes in parts: call again with the offset it gives. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        comment_id: { type: "integer", required: true, description: "The comment id." },
        offset: textOffsetParameter,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this GitHub comment?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Comment", value: String(args.comment_id) },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const comment = await accessOf(run).client.issueComment(
          owner,
          repo,
          positive(args.comment_id, "comment_id"),
          run.signal,
        )
        const number = issueNumberFromUrl(comment.issue_url)
        const header = [
          `Comment #${comment.id}`,
          `By: ${userLogin(comment.user)}`,
          ...(number === undefined ? [] : [`On: #${number}`]),
          `Created: ${comment.created_at}`,
          `Updated: ${comment.updated_at}`,
          `URL: ${comment.html_url}`,
        ].join("\n")
        const offset = args.offset ?? 0
        const view = documentText(
          `GitHub comment #${comment.id}`,
          header,
          comment.body,
          offset,
          (next) => `call github_get_comment again with offset ${next}`,
        )
        return {
          text: view.text,
          data: {
            comment: commentData(comment),
            text: { offset, shown: view.shown, total: comment.body.length },
          },
        }
      },
    }),
    tool({
      name: "list_pull_requests",
      description: `List GitHub pull requests in a repository, newest first unless sort says otherwise. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        state: {
          type: "string",
          enum: ["open", "closed", "all"],
          description: "Which pull requests to list; default open.",
        },
        head: { type: "string", description: "Filter by the head branch or owner:branch." },
        base: { type: "string", description: "Filter by the base branch." },
        sort: {
          type: "string",
          enum: ["created", "updated", "popularity", "long-running"],
        },
        direction: { type: "string", enum: ["asc", "desc"] },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List GitHub pull requests?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "State", value: args.state ?? "open" },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.pullRequests(
          owner,
          repo,
          {
            ...(args.state === undefined ? {} : { state: args.state }),
            ...(args.head === undefined ? {} : { head: args.head }),
            ...(args.base === undefined ? {} : { base: args.base }),
            ...(args.sort === undefined ? {} : { sort: args.sort }),
            ...(args.direction === undefined ? {} : { direction: args.direction }),
            ...page,
          },
          run.signal,
        )
        return {
          text: listText(
            "GitHub pull requests",
            found.items.map(pullLine),
            "No pull requests.",
            page,
            found.hasNext,
          ),
          data: {
            pulls: found.items.map(pullData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "get_pull_request",
      description: `Read one GitHub pull request: its fields, branches, mergeability and body. A long body comes in parts: call again with the offset it gives. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        offset: textOffsetParameter,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this GitHub pull request?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Pull request", value: String(args.number) },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const pull = await accessOf(run).client.pullRequest(
          owner,
          repo,
          positive(args.number, "number"),
          run.signal,
        )
        const data = pullData(pull)
        const header = pullHeader(data, `${owner}/${repo}`)
        const body = pull.body ?? ""
        const offset = args.offset ?? 0
        const view = documentText(
          `GitHub pull request #${pull.number}`,
          header,
          body,
          offset,
          (next) => `call github_get_pull_request again with offset ${next}`,
        )
        return {
          text: view.text,
          data: {
            pull: data,
            text: { offset, shown: view.shown, total: body.length },
          },
        }
      },
    }),
    tool({
      name: "get_pull_request_files",
      description: `List the changed files of a GitHub pull request with their patches. Large or binary files have no patch. GitHub returns at most 3,000 files. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this pull request's files?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Pull request", value: String(args.number) },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.pullRequestFiles(
          owner,
          repo,
          positive(args.number, "number"),
          page,
          run.signal,
        )
        return {
          text: listText(
            "GitHub pull request files",
            found.items.map(pullFileLine),
            "No files or no more files.",
            page,
            found.hasNext,
          ),
          data: {
            files: found.items.map(pullFileData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "list_pull_request_reviews",
      description: `List the reviews of a GitHub pull request in the order they were sent. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List this pull request's reviews?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Pull request", value: String(args.number) },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.pullRequestReviews(
          owner,
          repo,
          positive(args.number, "number"),
          page,
          run.signal,
        )
        return {
          text: listText(
            "GitHub pull request reviews",
            found.items.map(reviewLine),
            "No reviews.",
            page,
            found.hasNext,
          ),
          data: {
            reviews: found.items.map(reviewData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "list_pull_request_review_comments",
      description: `List the line comments of a GitHub pull request. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        number: numberParameter,
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List this pull request's review comments?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Pull request", value: String(args.number) },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.pullRequestReviewComments(
          owner,
          repo,
          positive(args.number, "number"),
          page,
          run.signal,
        )
        return {
          text: listText(
            "GitHub pull request review comments",
            found.items.map(reviewCommentLine),
            "No review comments.",
            page,
            found.hasNext,
          ),
          data: {
            comments: found.items.map(reviewCommentData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "list_commits",
      description: `List commits on a GitHub branch, tag or commit, newest first. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        ref: {
          type: "string",
          description: "A branch, tag or commit SHA; default the default branch.",
        },
        path: { type: "string", description: "Only commits that changed this path." },
        author: { type: "string", description: "Only commits by this login." },
        since: { type: "string", description: "Only commits on or after this time." },
        until: { type: "string", description: "Only commits on or before this time." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List GitHub commits?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Ref", value: args.ref ?? "default branch" },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.commits(
          owner,
          repo,
          {
            ...(args.ref === undefined ? {} : { ref: args.ref }),
            ...(args.path === undefined ? {} : { path: args.path }),
            ...(args.author === undefined ? {} : { author: args.author }),
            ...(args.since === undefined ? {} : { since: args.since }),
            ...(args.until === undefined ? {} : { until: args.until }),
            ...page,
          },
          run.signal,
        )
        return {
          text: listText(
            "GitHub commits",
            found.items.map(commitLine),
            "No commits.",
            page,
            found.hasNext,
          ),
          data: {
            commits: found.items.map(commitData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "get_commit",
      description: `Read one GitHub commit with its changed files and patches. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        sha: { type: "string", required: true, description: "The commit SHA." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this GitHub commit?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Commit", value: args.sha },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const commit = await accessOf(run).client.commit(owner, repo, args.sha, run.signal)
        const files = commit.files ?? []
        const text = [
          `Commit: ${commit.sha}`,
          `Author: ${commit.commit.author.name} <${commit.commit.author.email}>${commit.author === null || commit.author === undefined ? "" : ` (${commit.author.login})`}`,
          `Date: ${commit.commit.author.date}`,
          `URL: ${commit.html_url}`,
          untrusted("GitHub commit message", commit.commit.message),
          `Stats: +${commit.stats.additions} -${commit.stats.deletions} (${commit.stats.total} changes)`,
          ...(files.length === 0
            ? ["GitHub sent no changed files."]
            : [
                "Files:",
                ...files.map((file) =>
                  [
                    `- ${file.filename} ${file.status} +${file.additions} -${file.deletions}`,
                    file.patch === null || file.patch === undefined
                      ? "  no patch (binary or too large)"
                      : `  ${oneLine(file.patch)}`,
                  ].join("\n"),
                ),
              ]),
        ].join("\n")
        return {
          text,
          data: { commit: commitData(commit), ...commitFilesData(commit) },
        }
      },
    }),
    tool({
      name: "get_contents",
      description: `Read a file, or list a directory, in a GitHub repository at a ref. Files larger than 1 MiB and binary files come back as metadata only; a long text comes in parts with an offset. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        path: { type: "string", description: "The file or directory path; omit for the root." },
        ref: {
          type: "string",
          description: "A branch, tag or commit SHA; default the default branch.",
        },
        offset: textOffsetParameter,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read these GitHub contents?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Path", value: args.path ?? "(root)" },
          { label: "Ref", value: args.ref ?? "default branch" },
        ],
      }),
      async execute(args, run): Promise<ToolResult> {
        const { owner, repo } = repoArgs(args.repository)
        const path = checkedPath(args.path, true)
        const found = await accessOf(run).client.contents(owner, repo, path, args.ref, run.signal)
        if (found.kind === "directory") {
          return {
            text: listText(
              `GitHub directory ${path === "" ? "/" : path}`,
              found.entries.map(contentsEntryLine),
              "No entries.",
              { page: 1 },
              false,
            ),
            data: { kind: "directory", entries: found.entries.map(contentsEntryData) },
          }
        }
        const file = found.file
        const header = fileHeader({
          path: file.path,
          sha: file.sha,
          size: file.size,
          html_url: file.html_url,
        })
        const offset = args.offset ?? 0
        if (file.type !== "file") {
          return {
            text: `${header}\nThis entry is not a regular file; its content is not shown.`,
            data: {
              kind: "file",
              file: { name: file.name, path: file.path, sha: file.sha, size: file.size },
            },
          }
        }
        if (file.size > MAX_FILE_BYTES) {
          return {
            text: `${header}\nThis file is larger than 1 MiB; its content is not shown.`,
            data: {
              kind: "file",
              file: { name: file.name, path: file.path, sha: file.sha, size: file.size },
            },
          }
        }
        if (file.content === null || file.content === undefined) {
          return {
            text: `${header}\nGitHub sent no content for this file.`,
            data: {
              kind: "file",
              file: { name: file.name, path: file.path, sha: file.sha, size: file.size },
            },
          }
        }
        const bytes = Buffer.from(file.content, "base64")
        const decoded = decodeText(bytes)
        if (decoded === undefined) {
          return {
            text: `${header}\nThis is a binary file; its content is not shown.`,
            data: {
              kind: "file",
              file: { name: file.name, path: file.path, sha: file.sha, size: file.size },
            },
          }
        }
        const view = documentText(
          `GitHub file ${file.path}`,
          header,
          decoded,
          offset,
          (next) => `call github_get_contents again with offset ${next}`,
        )
        return {
          text: view.text,
          data: {
            kind: "file",
            file: { name: file.name, path: file.path, sha: file.sha, size: file.size },
            text: { offset, shown: view.shown, total: decoded.length },
          },
        }
      },
    }),
    tool({
      name: "list_branches",
      description: `List the branches of a GitHub repository. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List this repository's branches?",
        fields: [{ label: "Repository", value: args.repository }],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.branches(owner, repo, page, run.signal)
        return {
          text: listText(
            "GitHub branches",
            found.items.map(branchLine),
            "No branches.",
            page,
            found.hasNext,
          ),
          data: {
            branches: found.items.map(branchData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "list_releases",
      description: `List the releases of a GitHub repository. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List this repository's releases?",
        fields: [{ label: "Repository", value: args.repository }],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.releases(owner, repo, page, run.signal)
        return {
          text: listText(
            "GitHub releases",
            found.items.map(releaseLine),
            "No releases.",
            page,
            found.hasNext,
          ),
          data: {
            releases: found.items.map(releaseData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "get_release",
      description: `Read one GitHub release by its tag. A long body comes in parts: call again with the offset it gives. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        tag: { type: "string", required: true, description: "The release tag." },
        offset: textOffsetParameter,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this GitHub release?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Tag", value: args.tag },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const release = await accessOf(run).client.releaseByTag(owner, repo, args.tag, run.signal)
        const data = releaseData(release)
        const body = release.body ?? ""
        const offset = args.offset ?? 0
        const view = documentText(
          `GitHub release ${release.tag_name}`,
          releaseHeader(data),
          body,
          offset,
          (next) => `call github_get_release again with offset ${next}`,
        )
        return {
          text: view.text,
          data: {
            release: data,
            text: { offset, shown: view.shown, total: body.length },
          },
        }
      },
    }),
    tool({
      name: "list_workflow_runs",
      description: `List GitHub Actions workflow runs, newest first. Filter by workflow, branch, event, status or actor. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        workflow: {
          type: "string",
          description: "A workflow id or its file name; omit for all workflows.",
        },
        branch: { type: "string", description: "Only runs on this branch." },
        event: { type: "string", description: "Only runs triggered by this event." },
        status: { type: "string", description: "Only runs in this status or conclusion." },
        actor: { type: "string", description: "Only runs started by this login." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List GitHub Actions runs?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Workflow", value: args.workflow ?? "all" },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const page = pageOf(args)
        const found = await accessOf(run).client.workflowRuns(
          owner,
          repo,
          {
            ...(args.workflow === undefined ? {} : { workflow: args.workflow }),
            ...(args.branch === undefined ? {} : { branch: args.branch }),
            ...(args.event === undefined ? {} : { event: args.event }),
            ...(args.status === undefined ? {} : { status: args.status }),
            ...(args.actor === undefined ? {} : { actor: args.actor }),
            ...page,
          },
          run.signal,
        )
        return {
          text: listText(
            "GitHub Actions runs",
            found.items.map(runLine),
            "No workflow runs.",
            page,
            found.hasNext,
          ),
          data: {
            runs: found.items.map(runData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "get_workflow_run",
      description: `Read one GitHub Actions workflow run with its jobs and steps. Up to 100 jobs are shown. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        run_id: { type: "integer", required: true, description: "The workflow run id." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this GitHub Actions run?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Run", value: String(args.run_id) },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const runId = positive(args.run_id, "run_id")
        const workflowRun = await access.client.workflowRun(owner, repo, runId, run.signal)
        const jobs = await access.client.workflowRunJobs(
          owner,
          repo,
          runId,
          { limit: 100, page: 1 },
          run.signal,
        )
        const jobLines = jobs.items.flatMap((job) => [
          jobLine(job),
          ...(job.steps ?? []).map(
            (step) =>
              `  - ${step.number} ${oneLine(step.name)} ${step.status}${step.conclusion === null || step.conclusion === undefined ? "" : ` (${step.conclusion})`}`,
          ),
        ])
        const header = [
          `Workflow run #${workflowRun.id}${workflowRun.name === undefined ? "" : `: ${oneLine(workflowRun.name)}`}`,
          `Event: ${workflowRun.event}`,
          `Branch: ${workflowRun.head_branch ?? "unknown"} · ${workflowRun.head_sha}`,
          `Status: ${workflowRun.status}${workflowRun.conclusion === null || workflowRun.conclusion === undefined ? "" : ` (${workflowRun.conclusion})`}`,
          `Created: ${workflowRun.created_at}`,
          `Updated: ${workflowRun.updated_at}`,
          `URL: ${workflowRun.html_url}`,
          `Jobs: ${jobs.totalCount}`,
        ].join("\n")
        const jobText = listText("GitHub workflow jobs", jobLines, "No jobs.", { page: 1 }, false)
        const cut =
          jobs.totalCount > jobs.items.length
            ? `\nOnly ${jobs.items.length} of ${jobs.totalCount} jobs are shown.`
            : ""
        return {
          text: `${header}\n${jobText}${cut}`,
          data: {
            run: runData(workflowRun),
            jobs: jobs.items.map(jobData),
            jobsTotal: jobs.totalCount,
          },
        }
      },
    }),
    tool({
      name: "get_job_logs",
      description: `Read the end of a GitHub Actions job log. At most the last 64,000 characters are shown; the download is limited to 4 MiB. ${UNTRUSTED}`,
      parameters: {
        repository: repositoryParameter,
        job_id: { type: "integer", required: true, description: "The workflow job id." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LOG_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this GitHub Actions job log?",
        fields: [
          { label: "Repository", value: args.repository },
          { label: "Job", value: String(args.job_id) },
        ],
      }),
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const job = await access.client.workflowJob(
          owner,
          repo,
          positive(args.job_id, "job_id"),
          run.signal,
        )
        const location = await access.client.jobLogsLocation(owner, repo, job.id, run.signal)
        const bytes = await access.logs.fetch(location, MAX_LOG_BYTES, run.signal)
        const log = new TextDecoder("utf-8").decode(bytes)
        const header = [
          `Job #${job.id}: ${oneLine(job.name)}`,
          `Workflow: ${job.workflow_name ?? job.name}`,
          `Status: ${job.status}${job.conclusion === null || job.conclusion === undefined ? "" : ` (${job.conclusion})`}`,
          `URL: ${job.html_url}`,
          `Log: ${log.length} characters`,
        ].join("\n")
        const room = LOG_RESULT_CHARS - header.length - 300
        const tail = log.slice(Math.max(0, log.length - Math.max(room, 1)))
        return {
          text: `${header}\n${tail === "" ? "No log text." : untrusted("GitHub job log", tail)}`,
          data: {
            job: jobData(job),
            log: {
              totalChars: log.length,
              shownChars: tail.length,
              skippedChars: log.length - tail.length,
            },
          },
        }
      },
    }),
    tool({
      name: "list_notifications",
      description: `List the GitHub notifications of this account. The whole list is unread by default; all includes read ones. Notifications need a classic personal access token with the notifications (or repo) scope. ${UNTRUSTED}`,
      parameters: {
        all: { type: "boolean", description: "Include read notifications." },
        participating: { type: "boolean", description: "Only threads this account takes part in." },
        since: { type: "string", description: "Only notifications updated after this time." },
        before: { type: "string", description: "Only notifications updated before this time." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List GitHub notifications?",
        fields: [{ label: "All", value: args.all === true ? "yes" : "no" }],
      }),
      async execute(args, run) {
        const page = pageOf(args, 20, 50)
        const found = await accessOf(run).client.notifications(
          {
            ...(args.all === undefined ? {} : { all: args.all }),
            ...(args.participating === undefined ? {} : { participating: args.participating }),
            ...(args.since === undefined ? {} : { since: args.since }),
            ...(args.before === undefined ? {} : { before: args.before }),
            ...page,
          },
          undefined,
          run.signal,
        )
        return {
          text: listText(
            "GitHub notifications",
            found.items.map(notificationLine),
            "No notifications.",
            page,
            found.hasNext,
          ),
          data: {
            notifications: found.items.map(notificationData),
            pagination: paginationData(page, found.hasNext),
          },
        }
      },
    }),
    tool({
      name: "mark_notifications_read",
      description:
        "Mark GitHub notifications as read. Give thread_id for one thread, or last_read_at to mark the ones up to that time; without either, mark all as read. Notifications need a classic personal access token with the notifications (or repo) scope. This does not change anything other people see.",
      parameters: {
        thread_id: { type: "integer", description: "The notification thread id." },
        last_read_at: {
          type: "string",
          description: "Mark only notifications updated up to this time (ISO 8601).",
        },
      },
      permission: { default: "allow" },
      preview: (args) => ({
        title: "Mark GitHub notifications as read?",
        fields: [
          { label: "Thread", value: args.thread_id === undefined ? "all" : String(args.thread_id) },
          { label: "Up to", value: args.last_read_at ?? "now" },
        ],
      }),
      async execute(args, run) {
        if (args.thread_id !== undefined && args.last_read_at !== undefined) {
          throw new Error("give thread_id or last_read_at, not both")
        }
        const threadId =
          args.thread_id === undefined ? undefined : positive(args.thread_id, "thread_id")
        if (
          args.last_read_at !== undefined &&
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(args.last_read_at)
        ) {
          throw new Error("last_read_at must be a time like 2026-12-31T12:00:00Z")
        }
        await accessOf(run).client.markNotificationsRead(threadId, args.last_read_at, run.signal)
        return {
          text:
            threadId === undefined
              ? `Marked GitHub notifications as read${args.last_read_at === undefined ? "" : ` up to ${args.last_read_at}`}.`
              : `Marked notification thread ${threadId} as read.`,
          data: {
            threadId: threadId ?? null,
            lastReadAt: args.last_read_at ?? null,
          },
        }
      },
    }),
  ]
}
