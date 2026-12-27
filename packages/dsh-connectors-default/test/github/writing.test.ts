import { describe, expect, it } from "vitest"
import type { LedgerAction } from "../support/harness"
import { FULL, type StandardRepo, standardRepo } from "./support/fixtures"
import { failureOf, fieldsOf, githubSetup } from "./support/setup"

async function fixtureSetup(): Promise<{
  readonly setup: Awaited<ReturnType<typeof githubSetup>>
  readonly fixture: StandardRepo
}> {
  const setup = await githubSetup()
  const fixture = standardRepo(setup.fake)
  await setup.ready()
  return { setup, fixture }
}

async function pending(
  setup: Awaited<ReturnType<typeof githubSetup>>,
  tool: string,
  args: Record<string, unknown>,
): Promise<string> {
  const reply = await setup.run(tool, args)
  if (reply.actionId === undefined) throw new Error(`${tool} did not ask for approval`)
  return reply.actionId
}

function succeeded(action: LedgerAction): LedgerAction {
  expect(action.status.state, failureOf(action)).toBe("succeeded")
  return action
}

function failed(action: LedgerAction): string {
  expect(action.status.state).toBe("failed")
  return failureOf(action) ?? ""
}

describe("writing GitHub", () => {
  it("creates an issue and waits for approval", async () => {
    const { setup, fixture } = await fixtureSetup()
    const before = fixture.repo.issues.size
    const actionId = await pending(setup, "create_issue", {
      repository: FULL,
      title: "Add a test",
      body: "Please add a test.",
      labels: ["test"],
      assignees: ["ann"],
    })
    const action = setup.ledger.get(actionId)
    expect(action?.preview.title).toBe("Create a GitHub issue?")
    expect(fieldsOf(action ?? { preview: { fields: [] } })).toMatchObject({
      Repository: FULL,
      Title: "Add a test",
    })
    expect(action?.preview.body).toBe("Please add a test.")
    expect(fixture.repo.issues.size).toBe(before)
    const done = succeeded(await setup.approve(actionId))
    expect(done.status.state).toBe("succeeded")
    expect(fixture.repo.issues.size).toBe(before + 1)
    const created = [...fixture.repo.issues.values()].find((issue) => issue.title === "Add a test")
    expect(created).toMatchObject({ labels: ["test"], assignees: ["ann"], author: "bot" })
    expect(done.status.state === "succeeded" ? done.status.text : "").toContain("Created issue")
  })

  it("changes an issue and refuses if its fields changed after approval", async () => {
    const { setup, fixture } = await fixtureSetup()
    const actionId = await pending(setup, "update_issue", {
      repository: FULL,
      number: fixture.issue.number,
      title: "Fix the login form",
      body: "New body",
      state: "closed",
      state_reason: "completed",
    })
    const action = setup.ledger.get(actionId)
    expect(action?.preview.title).toBe("Change this GitHub issue?")
    expect(action?.preview.body).toBe("New body")
    expect(fixture.issue.title).toBe("Fix the login page")
    const done = succeeded(await setup.approve(actionId))
    expect(fixture.issue).toMatchObject({
      title: "Fix the login form",
      body: "New body",
      state: "closed",
      stateReason: "completed",
    })
    expect(done.status.state).toBe("succeeded")
    const second = await pending(setup, "update_issue", {
      repository: FULL,
      number: fixture.issue.number,
      title: "Another title",
    })
    fixture.issue.title = "Changed by someone else"
    const refused = await setup.approve(second)
    expect(failed(refused)).toContain("the issue changed since it was shown for approval")
    expect(fixture.issue.title).toBe("Changed by someone else")
  })

  it("replaces labels and assignees and checks the current values", async () => {
    const { setup, fixture } = await fixtureSetup()
    const labels = await pending(setup, "set_labels", {
      repository: FULL,
      number: fixture.issue.number,
      labels: ["bug", "help wanted"],
    })
    const labelAction = setup.ledger.get(labels)
    expect(fieldsOf(labelAction ?? { preview: { fields: [] } })).toMatchObject({
      Target: expect.stringContaining("Fix the login page"),
    })
    succeeded(await setup.approve(labels))
    expect(fixture.issue.labels).toEqual(["bug", "help wanted"])
    const assignees = await pending(setup, "set_assignees", {
      repository: FULL,
      number: fixture.issue.number,
      assignees: ["ann"],
    })
    fixture.issue.assignees.push("someone")
    const refused = await setup.approve(assignees)
    expect(failed(refused)).toContain("the assignees changed since they were shown for approval")
    expect(fixture.issue.assignees).toEqual(["bot", "someone"])

    const exact = await pending(setup, "set_assignees", {
      repository: FULL,
      number: fixture.issue.number,
      assignees: ["ann"],
    })
    succeeded(await setup.approve(exact))
    expect(fixture.issue.assignees).toEqual(["ann"])
  })

  it("writes, changes and deletes a comment with approval", async () => {
    const { setup, fixture } = await fixtureSetup()
    const commentId = await pending(setup, "create_comment", {
      repository: FULL,
      number: fixture.issue.number,
      body: "A new comment.",
    })
    const before = fixture.repo.comments.size
    const commentAction = setup.ledger.get(commentId)
    expect(commentAction?.preview.body).toBe("A new comment.")
    expect(fixture.repo.comments.size).toBe(before)
    succeeded(await setup.approve(commentId))
    expect(fixture.repo.comments.size).toBe(before + 1)
    const created = [...fixture.repo.comments.values()].find(
      (comment) => comment.body === "A new comment.",
    )
    expect(created).toMatchObject({ author: "bot" })

    const updateId = await pending(setup, "update_comment", {
      repository: FULL,
      comment_id: fixture.botComment.id,
      body: "A changed comment.",
    })
    const updateAction = setup.ledger.get(updateId)
    expect(fieldsOf(updateAction ?? { preview: { fields: [] } })).toMatchObject({
      Current: "I will look at it.",
    })
    fixture.botComment.body = "Changed by someone else"
    const updateRefused = await setup.approve(updateId)
    expect(failed(updateRefused)).toContain("the comment changed since it was shown for approval")
    expect(fixture.botComment.body).toBe("Changed by someone else")

    const updateAgain = await pending(setup, "update_comment", {
      repository: FULL,
      comment_id: fixture.botComment.id,
      body: "A changed comment.",
    })
    succeeded(await setup.approve(updateAgain))
    expect(fixture.botComment.body).toBe("A changed comment.")

    const deleteId = await pending(setup, "delete_comment", {
      repository: FULL,
      comment_id: fixture.botComment.id,
    })
    const deleteAction = setup.ledger.get(deleteId)
    expect(deleteAction?.preview.title).toBe("Delete this GitHub comment?")
    succeeded(await setup.approve(deleteId))
    expect(fixture.repo.comments.has(fixture.botComment.id)).toBe(false)
  })

  it("creates and changes a pull request", async () => {
    const { setup, fixture } = await fixtureSetup()
    setup.fake.addBranch(fixture.repo, "topic", "main")
    setup.fake.seedFile(fixture.repo, "topic", "NEW.md", "new file\n")
    const createId = await pending(setup, "create_pull_request", {
      repository: FULL,
      title: "Add a topic branch",
      head: "topic",
      base: "main",
      body: "From the topic branch.",
    })
    const createAction = setup.ledger.get(createId)
    expect(createAction?.preview.title).toBe("Create a GitHub pull request?")
    expect(fieldsOf(createAction ?? { preview: { fields: [] } })).toMatchObject({
      Head: expect.stringContaining("topic"),
      Base: expect.stringContaining("main"),
    })
    succeeded(await setup.approve(createId))
    const created = [...fixture.repo.pulls.values()].find(
      (pull) => pull.title === "Add a topic branch",
    )
    expect(created).toMatchObject({
      headRef: "topic",
      baseRef: "main",
      body: "From the topic branch.",
    })

    const updateId = await pending(setup, "update_pull_request", {
      repository: FULL,
      number: fixture.pull.number,
      title: "Add the login fix (ready)",
      state: "closed",
    })
    fixture.pull.title = "Changed by someone else"
    const refused = await setup.approve(updateId)
    expect(failed(refused)).toContain("the pull request changed since it was shown for approval")
    expect(fixture.pull.title).toBe("Changed by someone else")

    const updateAgain = await pending(setup, "update_pull_request", {
      repository: FULL,
      number: fixture.pull.number,
      title: "Add the login fix (ready)",
      body: "Updated.",
      base: "main",
      state: "closed",
    })
    succeeded(await setup.approve(updateAgain))
    expect(fixture.pull).toMatchObject({
      title: "Add the login fix (ready)",
      body: "Updated.",
      state: "closed",
    })
  })

  it("creates a review with line comments and checks the head", async () => {
    const { setup, fixture } = await fixtureSetup()
    const reviewId = await pending(setup, "create_review", {
      repository: FULL,
      number: fixture.pull.number,
      event: "comment",
      body: "Please check the line.",
      comments: [{ path: "src/app.ts", line: 2, side: "RIGHT", body: "This is new." }],
    })
    const reviewAction = setup.ledger.get(reviewId)
    expect(fieldsOf(reviewAction ?? { preview: { fields: [] } })).toMatchObject({
      Review: "comment",
      Commit: fixture.pull.headSha,
    })
    expect(reviewAction?.preview.body).toBe("Please check the line.")
    const reviewsBefore = fixture.repo.reviews.size
    succeeded(await setup.approve(reviewId))
    expect(fixture.repo.reviews.size).toBe(reviewsBefore + 1)
    expect([...fixture.repo.reviews.values()].at(-1)).toMatchObject({
      state: "COMMENTED",
      author: "bot",
    })
    expect([...fixture.repo.reviewComments.values()].at(-1)).toMatchObject({
      body: "This is new.",
      path: "src/app.ts",
      line: 2,
    })

    const staleId = await pending(setup, "create_review", {
      repository: FULL,
      number: fixture.pull.number,
      event: "approve",
    })
    fixture.pull.headSha = "moved-head"
    const refused = await setup.approve(staleId)
    expect(failed(refused)).toContain("the pull request head changed")
  })

  it("merges a pull request and refuses when the head moved", async () => {
    const { setup, fixture } = await fixtureSetup()
    const mergeId = await pending(setup, "merge_pull_request", {
      repository: FULL,
      number: fixture.pull.number,
      merge_method: "squash",
    })
    const mergeAction = setup.ledger.get(mergeId)
    expect(mergeAction?.preview.title).toBe("Merge this GitHub pull request?")
    expect(fieldsOf(mergeAction ?? { preview: { fields: [] } })).toMatchObject({
      Method: "squash",
    })
    succeeded(await setup.approve(mergeId))
    expect(fixture.pull).toMatchObject({ merged: true, state: "closed" })
    expect(fixture.pull.mergeCommitSha).toMatch(/^[0-9a-f]{40}$/)

    const { setup: second, fixture: other } = await fixtureSetup()
    const staleId = await pending(second, "merge_pull_request", {
      repository: FULL,
      number: other.pull.number,
    })
    other.pull.headSha = "moved-head"
    const refused = await second.approve(staleId)
    expect(failed(refused)).toContain("the head or base changed")
  })

  it("creates a branch and refuses if the start moved", async () => {
    const { setup, fixture } = await fixtureSetup()
    const branchId = await pending(setup, "create_branch", {
      repository: FULL,
      name: "release",
      from: "main",
    })
    const branchAction = setup.ledger.get(branchId)
    expect(fieldsOf(branchAction ?? { preview: { fields: [] } })).toMatchObject({
      Branch: "release",
    })
    succeeded(await setup.approve(branchId))
    expect(fixture.repo.branches.has("release")).toBe(true)

    const staleId = await pending(setup, "create_branch", {
      repository: FULL,
      name: "release-2",
      from: "main",
    })
    setup.fake.seedFile(fixture.repo, "main", "MOVED.md", "moved\n")
    const refused = await setup.approve(staleId)
    expect(failed(refused)).toContain("the start of the branch moved")
  })

  it("writes and deletes files through the contents API", async () => {
    const { setup, fixture } = await fixtureSetup()
    const writeId = await pending(setup, "write_file", {
      repository: FULL,
      path: "new.md",
      branch: "main",
      content: "# New file\n",
      message: "Add a new file",
    })
    const writeAction = setup.ledger.get(writeId)
    expect(writeAction?.preview.body).toBe("# New file\n")
    expect(fieldsOf(writeAction ?? { preview: { fields: [] } })).toMatchObject({
      File: "new.md",
      Change: "create a new file",
    })
    succeeded(await setup.approve(writeId))
    const tree = fixture.repo.trees.get(fixture.repo.branches.get("main") ?? "")
    expect(tree?.get("new.md")?.content.toString("utf8")).toBe("# New file\n")

    const updateId = await pending(setup, "write_file", {
      repository: FULL,
      path: "README.md",
      branch: "main",
      content: "# Changed\n",
      message: "Change the README",
    })
    setup.fake.seedFile(fixture.repo, "main", "README.md", "# Someone else\n")
    const refused = await setup.approve(updateId)
    expect(failed(refused)).toContain("the file changed since it was shown for approval")
    expect(fixture.repo.branches.has("main")).toBe(true)

    setup.fake.seedFile(fixture.repo, "main", "temp.md", "temp\n")
    const deleteId = await pending(setup, "delete_file", {
      repository: FULL,
      path: "temp.md",
      branch: "main",
      message: "Delete the temporary file",
    })
    succeeded(await setup.approve(deleteId))
    const after = fixture.repo.trees.get(fixture.repo.branches.get("main") ?? "")
    expect(after?.has("temp.md")).toBe(false)
  })

  it("creates a release and refuses if the target moved", async () => {
    const { setup, fixture } = await fixtureSetup()
    const releaseId = await pending(setup, "create_release", {
      repository: FULL,
      tag: "v2.0.0",
      target: "main",
      name: "Version 2",
      body: "Second release.",
      draft: false,
      prerelease: false,
    })
    const releaseAction = setup.ledger.get(releaseId)
    expect(releaseAction?.preview.body).toBe("Second release.")
    expect(fieldsOf(releaseAction ?? { preview: { fields: [] } })).toMatchObject({
      Tag: "v2.0.0",
      Name: "Version 2",
    })
    succeeded(await setup.approve(releaseId))
    expect([...fixture.repo.releases.values()].some((release) => release.tag === "v2.0.0")).toBe(
      true,
    )

    const staleId = await pending(setup, "create_release", {
      repository: FULL,
      tag: "v3.0.0",
      target: "main",
    })
    setup.fake.seedFile(fixture.repo, "main", "MOVED-RELEASE.md", "moved\n")
    const refused = await setup.approve(staleId)
    expect(failed(refused)).toContain("the target of the release moved")
  })

  it("re-runs a workflow and refuses when the run changed", async () => {
    const { setup, fixture } = await fixtureSetup()
    const runId = await pending(setup, "rerun_workflow", {
      repository: FULL,
      run_id: fixture.run.id,
      failed_only: true,
    })
    const runAction = setup.ledger.get(runId)
    expect(fieldsOf(runAction ?? { preview: { fields: [] } })).toMatchObject({
      Range: "failed jobs only",
    })
    succeeded(await setup.approve(runId))
    expect(fixture.run).toMatchObject({ runAttempt: 2, status: "in_progress" })

    const { setup: second, fixture: other } = await fixtureSetup()
    const staleId = await pending(second, "rerun_workflow", {
      repository: FULL,
      run_id: other.run.id,
    })
    other.run.runAttempt += 1
    const refused = await second.approve(staleId)
    expect(failed(refused)).toContain("the workflow run changed since it was shown")
  })
})
