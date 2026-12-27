import { z } from "zod"

export const UserRefSchema = z
  .object({
    login: z.string(),
    id: z.number().int().optional(),
    html_url: z.string().optional(),
  })
  .strip()

export type GitHubUserRef = z.infer<typeof UserRefSchema>

export const UserSchema = z
  .object({
    id: z.number().int(),
    login: z.string(),
    name: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
  })
  .strip()

export type GitHubUser = z.infer<typeof UserSchema>

export const LabelSchema = z.object({ name: z.string() }).strip()

export const MilestoneSchema = z
  .object({
    number: z.number().int(),
    title: z.string(),
    state: z.string().optional(),
  })
  .strip()

export const RepositorySchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    full_name: z.string(),
    owner: UserRefSchema,
    private: z.boolean(),
    visibility: z.string().optional(),
    html_url: z.string(),
    description: z.string().nullable().optional(),
    fork: z.boolean().optional(),
    default_branch: z.string(),
    archived: z.boolean(),
    topics: z.array(z.string()).optional(),
    pushed_at: z.string().nullable().optional(),
  })
  .strip()

export type GitHubRepository = z.infer<typeof RepositorySchema>

export const IssueSchema = z
  .object({
    id: z.number().int(),
    number: z.number().int(),
    title: z.string(),
    body: z.string().nullable().optional(),
    state: z.string(),
    state_reason: z.string().nullable().optional(),
    locked: z.boolean().optional(),
    labels: z.array(LabelSchema).optional(),
    assignees: z.array(UserRefSchema).optional(),
    user: UserRefSchema.optional(),
    milestone: MilestoneSchema.nullable().optional(),
    comments: z.number().int().optional(),
    created_at: z.string(),
    updated_at: z.string(),
    closed_at: z.string().nullable().optional(),
    html_url: z.string(),
    url: z.string().optional(),
    pull_request: z
      .object({
        url: z.string().optional(),
        html_url: z.string().optional(),
      })
      .strip()
      .optional(),
  })
  .strip()

export type GitHubIssue = z.infer<typeof IssueSchema>

export const IssueCommentSchema = z
  .object({
    id: z.number().int(),
    body: z.string(),
    user: UserRefSchema.optional(),
    created_at: z.string(),
    updated_at: z.string(),
    html_url: z.string(),
    issue_url: z.string().optional(),
  })
  .strip()

export type GitHubIssueComment = z.infer<typeof IssueCommentSchema>

export const PullRefSchema = z
  .object({
    ref: z.string(),
    sha: z.string(),
    label: z.string().optional(),
  })
  .strip()

export const PullSchema = z
  .object({
    id: z.number().int(),
    number: z.number().int(),
    title: z.string(),
    body: z.string().nullable().optional(),
    state: z.string(),
    draft: z.boolean().optional(),
    merged: z.boolean().optional(),
    mergeable: z.boolean().nullable().optional(),
    mergeable_state: z.string().optional(),
    labels: z.array(LabelSchema).optional(),
    assignees: z.array(UserRefSchema).optional(),
    user: UserRefSchema.optional(),
    milestone: MilestoneSchema.nullable().optional(),
    head: PullRefSchema,
    base: PullRefSchema,
    created_at: z.string(),
    updated_at: z.string(),
    closed_at: z.string().nullable().optional(),
    merged_at: z.string().nullable().optional(),
    merge_commit_sha: z.string().nullable().optional(),
    html_url: z.string(),
    url: z.string().optional(),
    changed_files: z.number().int().optional(),
    additions: z.number().int().optional(),
    deletions: z.number().int().optional(),
    commits: z.number().int().optional(),
  })
  .strip()

export type GitHubPull = z.infer<typeof PullSchema>

export const PullFileSchema = z
  .object({
    filename: z.string(),
    status: z.string(),
    additions: z.number().int(),
    deletions: z.number().int(),
    changes: z.number().int(),
    patch: z.string().nullable().optional(),
    previous_filename: z.string().nullable().optional(),
    sha: z.string().optional(),
  })
  .strip()

export type GitHubPullFile = z.infer<typeof PullFileSchema>

export const ReviewSchema = z
  .object({
    id: z.number().int(),
    body: z.string().nullable().optional(),
    state: z.string(),
    user: UserRefSchema.optional(),
    submitted_at: z.string().nullable().optional(),
    commit_id: z.string().nullable().optional(),
    html_url: z.string(),
  })
  .strip()

export type GitHubReview = z.infer<typeof ReviewSchema>

export const ReviewCommentSchema = z
  .object({
    id: z.number().int(),
    pull_request_review_id: z.number().int().nullable().optional(),
    body: z.string(),
    path: z.string(),
    line: z.number().int().nullable().optional(),
    original_line: z.number().int().nullable().optional(),
    side: z.string().nullable().optional(),
    start_line: z.number().int().nullable().optional(),
    start_side: z.string().nullable().optional(),
    diff_hunk: z.string().nullable().optional(),
    user: UserRefSchema.optional(),
    created_at: z.string(),
    updated_at: z.string(),
    in_reply_to_id: z.number().int().nullable().optional(),
    html_url: z.string(),
  })
  .strip()

export type GitHubReviewComment = z.infer<typeof ReviewCommentSchema>

export const CommitAuthorSchema = z
  .object({
    name: z.string(),
    email: z.string(),
    date: z.string(),
  })
  .strip()

export const CommitListItemSchema = z
  .object({
    sha: z.string(),
    commit: z
      .object({
        message: z.string(),
        author: CommitAuthorSchema,
        committer: CommitAuthorSchema.optional(),
      })
      .strip(),
    author: UserRefSchema.nullable().optional(),
    html_url: z.string(),
    parents: z.array(z.object({ sha: z.string() }).strip()).optional(),
  })
  .strip()

export type GitHubCommitListItem = z.infer<typeof CommitListItemSchema>

export const CommitFileSchema = z
  .object({
    filename: z.string(),
    status: z.string(),
    additions: z.number().int(),
    deletions: z.number().int(),
    changes: z.number().int(),
    patch: z.string().nullable().optional(),
    previous_filename: z.string().nullable().optional(),
  })
  .strip()

export const CommitSchema = CommitListItemSchema.extend({
  stats: z
    .object({
      additions: z.number().int(),
      deletions: z.number().int(),
      total: z.number().int(),
    })
    .strip(),
  files: z.array(CommitFileSchema).optional(),
}).strip()

export type GitHubCommit = z.infer<typeof CommitSchema>

export const ContentsFileSchema = z
  .object({
    type: z.string(),
    encoding: z.string().nullable().optional(),
    size: z.number().int(),
    name: z.string(),
    path: z.string(),
    content: z.string().nullable().optional(),
    sha: z.string(),
    url: z.string().optional(),
    html_url: z.string().nullable().optional(),
    download_url: z.string().nullable().optional(),
    submodule_git_url: z.string().optional(),
  })
  .strip()

export type GitHubContentsFile = z.infer<typeof ContentsFileSchema>

export const ContentsEntrySchema = z
  .object({
    type: z.string(),
    size: z.number().int().optional(),
    name: z.string(),
    path: z.string(),
    sha: z.string().optional(),
    url: z.string().optional(),
    html_url: z.string().nullable().optional(),
    download_url: z.string().nullable().optional(),
    submodule_git_url: z.string().optional(),
  })
  .strip()

export type GitHubContentsEntry = z.infer<typeof ContentsEntrySchema>

export const BranchSchema = z
  .object({
    name: z.string(),
    commit: z.object({ sha: z.string() }).strip(),
    protected: z.boolean().optional(),
  })
  .strip()

export type GitHubBranch = z.infer<typeof BranchSchema>

export const ReleaseSchema = z
  .object({
    id: z.number().int(),
    tag_name: z.string(),
    target_commitish: z.string().optional(),
    name: z.string().nullable().optional(),
    body: z.string().nullable().optional(),
    draft: z.boolean(),
    prerelease: z.boolean(),
    author: UserRefSchema.optional(),
    created_at: z.string(),
    published_at: z.string().nullable().optional(),
    html_url: z.string(),
  })
  .strip()

export type GitHubRelease = z.infer<typeof ReleaseSchema>

export const WorkflowStepSchema = z
  .object({
    name: z.string(),
    status: z.string(),
    conclusion: z.string().nullable().optional(),
    number: z.number().int(),
    started_at: z.string().nullable().optional(),
    completed_at: z.string().nullable().optional(),
  })
  .strip()

export type GitHubWorkflowStep = z.infer<typeof WorkflowStepSchema>

export const WorkflowJobSchema = z
  .object({
    id: z.number().int(),
    run_id: z.number().int(),
    run_attempt: z.number().int().optional(),
    name: z.string(),
    status: z.string(),
    conclusion: z.string().nullable().optional(),
    started_at: z.string().nullable().optional(),
    completed_at: z.string().nullable().optional(),
    html_url: z.string(),
    steps: z.array(WorkflowStepSchema).optional(),
    workflow_name: z.string().optional(),
    head_branch: z.string().optional(),
    head_sha: z.string().optional(),
  })
  .strip()

export type GitHubWorkflowJob = z.infer<typeof WorkflowJobSchema>

export const WorkflowRunSchema = z
  .object({
    id: z.number().int(),
    name: z.string().optional(),
    workflow_id: z.number().int().optional(),
    head_branch: z.string().nullable().optional(),
    head_sha: z.string(),
    run_number: z.number().int().optional(),
    run_attempt: z.number().int().optional(),
    event: z.string(),
    status: z.string(),
    conclusion: z.string().nullable().optional(),
    actor: UserRefSchema.optional(),
    created_at: z.string(),
    updated_at: z.string(),
    html_url: z.string(),
  })
  .strip()

export type GitHubWorkflowRun = z.infer<typeof WorkflowRunSchema>

export const WorkflowRunsPageSchema = z
  .object({
    total_count: z.number().int(),
    workflow_runs: z.array(WorkflowRunSchema),
  })
  .strip()

export const WorkflowJobsPageSchema = z
  .object({
    total_count: z.number().int(),
    jobs: z.array(WorkflowJobSchema),
  })
  .strip()

export const NotificationRepositorySchema = z
  .object({
    id: z.number().int().optional(),
    name: z.string(),
    full_name: z.string(),
    private: z.boolean().optional(),
    html_url: z.string().optional(),
    owner: UserRefSchema.optional(),
  })
  .strip()

export const NotificationSchema = z
  .object({
    id: z.string(),
    repository: NotificationRepositorySchema,
    subject: z
      .object({
        title: z.string(),
        url: z.string().nullable().optional(),
        latest_comment_url: z.string().nullable().optional(),
        type: z.string(),
      })
      .strip(),
    reason: z.string(),
    unread: z.boolean(),
    updated_at: z.string(),
    last_read_at: z.string().nullable().optional(),
    url: z.string().optional(),
    subscription_url: z.string().optional(),
  })
  .strip()

export type GitHubNotification = z.infer<typeof NotificationSchema>

export const SearchCodeItemSchema = z
  .object({
    name: z.string(),
    path: z.string(),
    sha: z.string(),
    html_url: z.string(),
    repository: RepositorySchema,
  })
  .strip()

export const SearchCommitItemSchema = CommitListItemSchema.extend({
  repository: RepositorySchema,
}).strip()

export type GitHubSearchCommit = z.infer<typeof SearchCommitItemSchema>

export function searchPageSchema<T extends z.ZodType>(item: T) {
  return z
    .object({
      total_count: z.number().int(),
      incomplete_results: z.boolean().optional(),
      items: z.array(item),
    })
    .strip()
}
