import {
  ANN,
  BOT,
  type FakeComment,
  type FakeGitHub,
  type FakeIssue,
  type FakeJob,
  type FakePull,
  type FakeRelease,
  type FakeRepo,
  type FakeReview,
  type FakeReviewComment,
  type FakeWorkflowRun,
} from "../../fakes/fake-github/index"

export const OWNER = "octo"
export const REPO = "demo"
export const FULL = `${OWNER}/${REPO}`

export interface StandardRepo {
  readonly repo: FakeRepo
  readonly issue: FakeIssue
  readonly secondIssue: FakeIssue
  readonly pull: FakePull
  readonly comment: FakeComment
  readonly botComment: FakeComment
  readonly review: FakeReview
  readonly reviewComment: FakeReviewComment
  readonly release: FakeRelease
  readonly run: FakeWorkflowRun
  readonly job: FakeJob
  readonly readmeCommit: string
}

export function standardRepo(fake: FakeGitHub): StandardRepo {
  const repo = fake.addRepo({
    owner: OWNER,
    name: REPO,
    description: "A demo repository for tests",
    topics: ["demo", "test"],
  })
  const readmeCommit = fake.seedFile(repo, "main", "README.md", "# Demo\n\nHello.\n", BOT)
  fake.seedFile(repo, "main", "docs/guide.md", "A short guide.\n", BOT)
  fake.seedFile(repo, "main", "binary.bin", Buffer.from([0, 1, 2, 3]), BOT)
  const branch = "feature"
  fake.addBranch(repo, branch, "main")
  fake.seedFile(repo, branch, "src/app.ts", "export const value = 1\n", BOT)
  const issue = fake.addIssue(repo, {
    title: "Fix the login page",
    body: "The login form fails when the password has a space.",
    labels: ["bug"],
    assignees: [BOT.login],
    author: ANN.login,
  })
  const secondIssue = fake.addIssue(repo, {
    title: "Write the setup guide",
    body: "The guide should explain the token.",
    author: ANN.login,
  })
  const comment = fake.addComment(repo, {
    issueNumber: issue.number,
    body: "I can reproduce this.",
    author: ANN.login,
  })
  const botComment = fake.addComment(repo, {
    issueNumber: issue.number,
    body: "I will look at it.",
    author: BOT.login,
  })
  const pull = fake.addPull(repo, {
    title: "Add the login fix",
    body: "This fixes the space in the password.",
    head: branch,
    base: "main",
    author: ANN.login,
    files: [
      {
        filename: "src/app.ts",
        status: "modified",
        additions: 2,
        deletions: 1,
        changes: 3,
        patch:
          "@@ -1 +1,2 @@\n-export const value = 0\n+export const value = 1\n+export const fixed = true",
      },
    ],
  })
  const review = fake.addReview(repo, {
    pullNumber: pull.number,
    body: "Looks good.",
    state: "APPROVED",
    author: ANN.login,
  })
  const reviewComment = fake.addReviewComment(repo, {
    pullNumber: pull.number,
    body: "This line is fine.",
    path: "src/app.ts",
    line: 2,
    side: "RIGHT",
    author: ANN.login,
    reviewId: review.id,
    diffHunk: "@@ -1 +1,2 @@",
  })
  const release = fake.addRelease(repo, {
    tag: "v1.0.0",
    name: "Version 1",
    body: "First release.",
  })
  const run = fake.addRun(repo, {
    name: "CI",
    workflowFile: "ci.yml",
    headBranch: "main",
    event: "push",
    status: "completed",
    conclusion: "failure",
    author: BOT.login,
    jobs: [
      {
        name: "build",
        status: "completed",
        conclusion: "failure",
        logs: "setup\ncompile\nboom\n",
        steps: [
          { name: "Set up", status: "completed", conclusion: "success" },
          { name: "Build", status: "completed", conclusion: "failure" },
        ],
      },
    ],
  })
  const job = run.jobs[0]
  if (job === undefined) throw new Error("the run has no job")
  return {
    repo,
    issue,
    secondIssue,
    pull,
    comment,
    botComment,
    review,
    reviewComment,
    release,
    run,
    job,
    readmeCommit: readmeCommit.sha,
  }
}
