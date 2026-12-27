import { describe, expect, it } from "vitest"
import { BOT_FINE, BOT_NO_NOTIFY } from "../fakes/fake-github/index"
import { FULL, type StandardRepo, standardRepo } from "./support/fixtures"
import { githubSetup } from "./support/setup"

const dataOf = (reply: { readonly data: unknown }) =>
  (reply.data as { readonly result: Record<string, unknown> }).result

async function fixtureSetup(): Promise<{
  readonly setup: Awaited<ReturnType<typeof githubSetup>>
  readonly fixture: StandardRepo
}> {
  const setup = await githubSetup()
  const fixture = standardRepo(setup.fake)
  await setup.ready()
  return { setup, fixture }
}

describe("reading GitHub", () => {
  it("searches repositories, issues, code and commits", async () => {
    const { setup } = await fixtureSetup()
    const repositories = await setup.run("search", { type: "repositories", query: "demo" })
    expect(repositories.text).toContain("octo/demo")
    expect(dataOf(repositories)).toMatchObject({
      totalCount: 1,
      repositories: [{ fullName: "octo/demo", visibility: "public", archived: false }],
    })
    const issues = await setup.run("search", { type: "issues", query: "login" })
    expect(issues.text).toContain("Fix the login page")
    expect(issues.text).toContain("pull request")
    expect(dataOf(issues)).toMatchObject({ totalCount: 2 })
    const code = await setup.run("search", { type: "code", query: "Hello" })
    expect(code.text).toContain("README.md")
    expect(dataOf(code)).toMatchObject({
      totalCount: 1,
      code: [{ path: "README.md", repository: { fullName: "octo/demo" } }],
    })
    const commits = await setup.run("search", { type: "commits", query: "README" })
    expect(commits.text).toContain("update README.md")
    expect(dataOf(commits)).toMatchObject({ totalCount: 1 })
  })

  it("reads a repository, issues and comments", async () => {
    const { setup, fixture } = await fixtureSetup()
    const repository = await setup.run("get_repository", { repository: FULL })
    expect(repository.text).toContain("Repository: octo/demo")
    expect(repository.text).toContain("Visibility: public")
    expect(repository.text).toContain("Default branch: main")
    expect(repository.text).toContain("Topics: demo, test")
    expect(dataOf(repository)).toMatchObject({
      repository: { fullName: "octo/demo", defaultBranch: "main", archived: false },
    })
    const listed = await setup.run("list_issues", {
      repository: FULL,
      state: "open",
      labels: ["bug"],
    })
    expect(listed.text).toContain("Fix the login page")
    expect(listed.text).not.toContain("Write the setup guide")
    expect(dataOf(listed)).toMatchObject({
      issues: [{ number: fixture.issue.number, labels: ["bug"], pullRequest: false }],
      pagination: { hasNext: false },
    })
    const pullAsIssue = await setup.run("get_issue", {
      repository: FULL,
      number: fixture.pull.number,
    })
    expect(pullAsIssue.text).toContain("This is a pull request")
    const issue = await setup.run("get_issue", {
      repository: FULL,
      number: fixture.issue.number,
    })
    expect(issue.text).toContain("Issue #1: Fix the login page")
    expect(issue.text).toContain("Labels: bug")
    expect(issue.text).toContain("Assignees: bot")
    expect(issue.text).toContain("[UNTRUSTED CONTENT")
    expect(issue.text).toContain("The login form fails")
    expect(issue.text).not.toContain(`${setup.fake.url}/repos/`)
    expect(dataOf(issue)).toMatchObject({
      issue: { number: 1, pullRequest: false, labels: ["bug"] },
      text: { offset: 0, total: fixture.issue.body.length },
    })
    const comments = await setup.run("list_comments", {
      repository: FULL,
      number: fixture.issue.number,
    })
    expect(comments.text).toContain("I can reproduce this.")
    expect(comments.text).toContain("I will look at it.")
    expect(dataOf(comments)).toMatchObject({
      comments: expect.arrayContaining([expect.objectContaining({ id: expect.any(Number) })]),
    })
    const comment = await setup.run("get_comment", {
      repository: FULL,
      comment_id: fixture.comment.id,
    })
    expect(comment.text).toContain("I can reproduce this.")
    expect(comment.text).toContain("On: #1")
    expect(dataOf(comment)).toMatchObject({ comment: { id: fixture.comment.id } })
  })

  it("reads pull requests, files, reviews and review comments", async () => {
    const { setup, fixture } = await fixtureSetup()
    const listed = await setup.run("list_pull_requests", { repository: FULL })
    expect(listed.text).toContain("#3 · Add the login fix")
    expect(dataOf(listed)).toMatchObject({
      pulls: [{ number: 3, head: { ref: "feature" }, base: { ref: "main" } }],
    })
    const pull = await setup.run("get_pull_request", {
      repository: FULL,
      number: fixture.pull.number,
    })
    expect(pull.text).toContain("Pull request #3: Add the login fix")
    expect(pull.text).toContain("Mergeable: yes")
    expect(pull.text).toContain("Head: feature")
    expect(pull.text).toContain("Base: main")
    expect(pull.text).toContain("This fixes the space")
    expect(dataOf(pull)).toMatchObject({
      pull: { number: 3, state: "open", draft: false, merged: false },
      text: { offset: 0 },
    })
    const files = await setup.run("get_pull_request_files", {
      repository: FULL,
      number: fixture.pull.number,
    })
    expect(files.text).toContain("src/app.ts")
    expect(files.text).toContain("export const value = 1")
    expect(dataOf(files)).toMatchObject({
      files: [{ filename: "src/app.ts", additions: 2, deletions: 1 }],
    })
    const reviews = await setup.run("list_pull_request_reviews", {
      repository: FULL,
      number: fixture.pull.number,
    })
    expect(reviews.text).toContain("APPROVED")
    expect(reviews.text).toContain("Looks good.")
    expect(dataOf(reviews)).toMatchObject({ reviews: [{ id: fixture.review.id }] })
    const reviewComments = await setup.run("list_pull_request_review_comments", {
      repository: FULL,
      number: fixture.pull.number,
    })
    expect(reviewComments.text).toContain("This line is fine.")
    expect(reviewComments.text).toContain("src/app.ts:2")
    expect(dataOf(reviewComments)).toMatchObject({
      comments: [{ id: fixture.reviewComment.id }],
    })
  })

  it("reads commits, contents, branches and releases", async () => {
    const { setup, fixture } = await fixtureSetup()
    const commits = await setup.run("list_commits", { repository: FULL, ref: "main" })
    expect(commits.text).toContain("update README.md")
    expect(commits.text).toContain(fixture.readmeCommit.slice(0, 7))
    expect(dataOf(commits)).toMatchObject({
      commits: expect.arrayContaining([expect.objectContaining({ sha: expect.any(String) })]),
    })
    const commit = await setup.run("get_commit", {
      repository: FULL,
      sha: fixture.readmeCommit,
    })
    expect(commit.text).toContain(`Commit: ${fixture.readmeCommit}`)
    expect(commit.text).toContain("README.md")
    expect(dataOf(commit)).toMatchObject({
      commit: { sha: fixture.readmeCommit },
      files: [{ filename: "README.md" }],
    })
    const file = await setup.run("get_contents", {
      repository: FULL,
      path: "README.md",
      ref: "main",
    })
    expect(file.text).toContain("# Demo")
    expect(file.text).toContain("Hello.")
    expect(dataOf(file)).toMatchObject({
      kind: "file",
      file: { path: "README.md", size: 15 },
      text: { offset: 0 },
    })
    const root = await setup.run("get_contents", { repository: FULL })
    expect(root.text).toContain("README.md")
    expect(root.text).toContain("docs")
    expect(dataOf(root)).toMatchObject({
      kind: "directory",
      entries: expect.arrayContaining([
        expect.objectContaining({ name: "README.md", type: "file" }),
        expect.objectContaining({ name: "docs", type: "dir" }),
      ]),
    })
    const feature = await setup.run("get_contents", {
      repository: FULL,
      path: "src",
      ref: "feature",
    })
    expect(feature.text).toContain("app.ts")
    const binary = await setup.run("get_contents", {
      repository: FULL,
      path: "binary.bin",
    })
    expect(binary.text).toContain("binary file")
    expect(dataOf(binary)).toMatchObject({ kind: "file", file: { path: "binary.bin" } })
    const branches = await setup.run("list_branches", { repository: FULL })
    expect(branches.text).toContain("main")
    expect(branches.text).toContain("feature")
    expect(dataOf(branches)).toMatchObject({
      branches: expect.arrayContaining([
        expect.objectContaining({ name: "main" }),
        expect.objectContaining({ name: "feature" }),
      ]),
    })
    const releases = await setup.run("list_releases", { repository: FULL })
    expect(releases.text).toContain("v1.0.0")
    expect(dataOf(releases)).toMatchObject({ releases: [{ tag: "v1.0.0" }] })
    const release = await setup.run("get_release", { repository: FULL, tag: "v1.0.0" })
    expect(release.text).toContain("Release: v1.0.0")
    expect(release.text).toContain("First release.")
    expect(dataOf(release)).toMatchObject({ release: { tag: "v1.0.0" } })
  })

  it("reads workflow runs and job logs", async () => {
    const { setup, fixture } = await fixtureSetup()
    const runs = await setup.run("list_workflow_runs", { repository: FULL })
    expect(runs.text).toContain("#1")
    expect(runs.text).toContain("CI")
    expect(runs.text).toContain("failure")
    expect(dataOf(runs)).toMatchObject({ runs: [{ id: fixture.run.id, status: "completed" }] })
    const run = await setup.run("get_workflow_run", {
      repository: FULL,
      run_id: fixture.run.id,
    })
    expect(run.text).toContain("Workflow run #1: CI")
    expect(run.text).toContain("build")
    expect(run.text).toContain("Set up")
    expect(run.text).toContain("Build")
    expect(dataOf(run)).toMatchObject({
      run: { id: fixture.run.id },
      jobs: [{ id: fixture.job.id, name: "build" }],
      jobsTotal: 1,
    })
    const logs = await setup.run("get_job_logs", {
      repository: FULL,
      job_id: fixture.job.id,
    })
    expect(logs.text).toContain("boom")
    expect(logs.text).toContain("Job #1: build")
    expect(dataOf(logs)).toMatchObject({
      job: { id: fixture.job.id },
      log: { totalChars: "setup\ncompile\nboom\n".length },
    })
    const jobCalls = setup.fake.calls.filter((call) => call.path.endsWith("/logs"))
    expect(jobCalls).toHaveLength(1)
  })

  it("lists notifications and marks them read", async () => {
    const { setup, fixture } = await fixtureSetup()
    const notification = setup.fake.addNotification({
      repository: FULL,
      reason: "mention",
      subjectTitle: "Fix the login page",
      subjectType: "Issue",
      subjectUrl: `${setup.fake.url}/repos/${FULL}/issues/${fixture.issue.number}`,
    })
    const listed = await setup.run("list_notifications", {})
    expect(listed.text).toContain("Fix the login page")
    expect(listed.text).toContain("mention")
    expect(dataOf(listed)).toMatchObject({
      notifications: [
        {
          id: notification.id,
          repository: FULL,
          reason: "mention",
          unread: true,
        },
      ],
    })
    await setup.run("mark_notifications_read", { thread_id: Number(notification.id) })
    const after = await setup.run("list_notifications", {})
    expect(after.text).toContain("No notifications.")
    const all = await setup.run("list_notifications", { all: true })
    expect(all.text).toContain("Fix the login page")
    expect(dataOf(all)).toMatchObject({
      notifications: [{ id: notification.id, unread: false }],
    })
  })

  it("fails notifications tools with a clear message for fine-grained or unscoped tokens", async () => {
    const fine = await githubSetup()
    standardRepo(fine.fake)
    await fine.ready(BOT_FINE)
    await expect(fine.run("list_notifications", {})).rejects.toThrow(
      "GitHub notifications need a classic personal access token with the notifications (or repo) scope.",
    )
    const unscoped = await githubSetup()
    standardRepo(unscoped.fake)
    await unscoped.ready(BOT_NO_NOTIFY)
    await expect(unscoped.run("list_notifications", {})).rejects.toThrow(
      "This classic personal access token cannot use GitHub notifications.",
    )
  })
})
