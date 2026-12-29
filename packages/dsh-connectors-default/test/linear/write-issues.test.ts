import { describe, expect, it } from "vitest"
import { ANN, ENG } from "./support/fake-linear"
import { approve, ask, failureOf, fieldsOf, linearSetup } from "./support/setup"

describe("creating Linear issues", () => {
  it("asks first with the resolved issue facts and then creates it", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const description = "Ask Ann at https://linear.app/acme/profiles/ann"
    const action = await ask(setup, "create_issue", {
      team: "ENG",
      title: "New issue",
      description,
      state: "state-eng-todo",
      assignee: "me",
      priority: "urgent",
      labels: ["label-bug"],
      estimate: 5,
      project: "linear-connector",
      cycle: "cycle-eng-6",
      parent: "ENG-1",
    })
    expect(setup.fake.calls("IssueCreate")).toEqual([])
    expect(action.preview.title).toBe("Create a Linear issue?")
    expect(action.preview.body).toBe(description)
    expect(fieldsOf(action)).toMatchObject({
      Title: "New issue",
      Team: "Engineering (private)",
      State: "Todo",
      Assignee: "Ann",
      Priority: "Urgent",
      Labels: "Bug",
      Estimate: "5",
      "Due date": "none",
      Project: "Linear connector",
      Cycle: "Cycle 6",
      Parent: "ENG-1 Fix login",
      "Mentions (notified)": "https://linear.app/acme/profiles/ann",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueCreate")?.variables).toEqual({
      input: {
        teamId: ENG.id,
        title: "New issue",
        description,
        stateId: "state-eng-todo",
        assigneeId: ANN.id,
        priority: 1,
        labelIds: ["label-bug"],
        estimate: 5,
        projectId: "project-linear",
        cycleId: "cycle-eng-6",
        parentId: "issue-1",
      },
    })
    const created = [...setup.fake.issues.values()].find((issue) => issue.title === "New issue")
    expect(created).toMatchObject({
      identifier: "ENG-5",
      description,
      teamId: ENG.id,
      stateId: "state-eng-todo",
      assigneeId: ANN.id,
      priority: 1,
      labelIds: ["label-bug"],
      estimate: 5,
      projectId: "project-linear",
      cycleId: "cycle-eng-6",
      parentId: "issue-1",
    })
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      issue: { identifier: "ENG-5", title: "New issue", parent: { identifier: "ENG-1" } },
    })
  })

  it("sets the due date of a new issue", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "create_issue", {
      team: "ENG",
      title: "New issue",
      due_date: "2027-01-15",
    })
    expect(setup.fake.calls("IssueCreate")).toEqual([])
    expect(fieldsOf(action)["Due date"]).toBe("2027-01-15")
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueCreate")?.variables).toEqual({
      input: { teamId: ENG.id, title: "New issue", dueDate: "2027-01-15" },
    })
    const created = [...setup.fake.issues.values()].find((issue) => issue.title === "New issue")
    expect(created).toMatchObject({ dueDate: "2027-01-15" })
  })

  it("refuses an invalid due date before asking", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const before = setup.ledger.list("b1").length
    await expect(
      ask(setup, "create_issue", { team: "ENG", title: "New issue", due_date: "12/31/2026" }),
    ).rejects.toThrow("due_date must be a date like 2026-12-31")
    expect(setup.ledger.list("b1")).toHaveLength(before)
    expect(setup.fake.calls("IssueCreate")).toEqual([])
  })

  it("stops when who can see the team changed while the issue waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "create_issue", { team: "ENG", title: "New issue" })
    const team = setup.fake.teams.get(ENG.id)
    if (team === undefined) throw new Error("no engineering team")
    team.visibility = "public"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBe(
      "who can see the team changed since it was shown for approval; who can see the issue changed",
    )
    expect(setup.fake.calls("IssueCreate")).toEqual([])
  })

  it("refuses a workflow state from another team before asking", async () => {
    const setup = await linearSetup()
    await setup.ready()
    await expect(
      ask(setup, "create_issue", {
        team: "ENG",
        title: "New issue",
        state: "state-ops-backlog",
      }),
    ).rejects.toThrow("the workflow state Backlog is not in this team")
  })
})

describe("changing Linear issues", () => {
  it("asks with the changed facts and then updates the issue", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const description = "New body https://linear.app/acme/profiles/bob"
    const action = await ask(setup, "update_issue", {
      issue: "ENG-1",
      title: "Fix the login",
      description,
      state: "state-eng-progress",
      assignee: "me",
      priority: "urgent",
      labels: ["label-feature"],
      estimate: 5,
      due_date: "2027-01-15",
      project: null,
      cycle: null,
      parent: null,
    })
    expect(setup.fake.calls("IssueUpdate")).toEqual([])
    expect(action.preview.title).toBe("Change this Linear issue?")
    expect(action.preview.body).toBe(description)
    expect(fieldsOf(action)).toMatchObject({
      Issue: "ENG-1 Fix login",
      Team: "Engineering (private)",
      Title: "Fix login → Fix the login",
      State: "Todo → In Progress",
      Assignee: "Ann → Ann",
      Priority: "High → Urgent",
      Labels: "Bug → Feature",
      Estimate: "3 → 5",
      "Due date": "2026-12-20 → 2027-01-15",
      Project: "Linear connector → none",
      Cycle: "Cycle 6 → none",
      Parent: "none → none",
      Description: "replaced; the new text is below the fields",
      "Mentions (notified)": "https://linear.app/acme/profiles/bob",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueUpdate")?.variables).toEqual({
      id: "issue-1",
      input: {
        title: "Fix the login",
        description,
        stateId: "state-eng-progress",
        assigneeId: ANN.id,
        priority: 1,
        labelIds: ["label-feature"],
        estimate: 5,
        dueDate: "2027-01-15",
        projectId: null,
        cycleId: null,
        parentId: null,
      },
    })
    expect(setup.fake.issues.get("issue-1")).toMatchObject({
      title: "Fix the login",
      description,
      stateId: "state-eng-progress",
      assigneeId: ANN.id,
      priority: 1,
      labelIds: ["label-feature"],
      estimate: 5,
      dueDate: "2027-01-15",
      projectId: null,
      cycleId: null,
      parentId: null,
    })
  })

  it("clears the due date with null", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "update_issue", { issue: "ENG-1", due_date: null })
    expect(setup.fake.calls("IssueUpdate")).toEqual([])
    expect(action.preview.title).toBe("Change this Linear issue?")
    expect(fieldsOf(action)["Due date"]).toBe("2026-12-20 → none")
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueUpdate")?.variables).toEqual({
      id: "issue-1",
      input: { dueDate: null },
    })
    expect(setup.fake.issues.get("issue-1")?.dueDate).toBeNull()
  })

  it("refuses an invalid due date before asking for an update", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const before = setup.ledger.list("b1").length
    await expect(
      ask(setup, "update_issue", { issue: "ENG-1", due_date: "12/31/2026" }),
    ).rejects.toThrow("due_date must be a date like 2026-12-31")
    expect(setup.ledger.list("b1")).toHaveLength(before)
    expect(setup.fake.calls("IssueUpdate")).toEqual([])
  })

  it("stops when the issue changed while the update waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "update_issue", {
      issue: "ENG-1",
      title: "New title",
    })
    const issue = setup.fake.issues.get("issue-1")
    if (issue === undefined) throw new Error("no issue-1")
    issue.updatedAt = "2026-12-09T10:00:00.000Z"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("the issue changed since it was shown for approval")
    expect(setup.fake.calls("IssueUpdate")).toEqual([])
  })
})

describe("archiving and deleting Linear issues", () => {
  it("asks before archiving an issue and its sub-issues", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "archive_issue", { issue: "ENG-1" })
    expect(setup.fake.calls("IssueArchive")).toEqual([])
    expect(action.preview.title).toBe("Archive this Linear issue?")
    expect(fieldsOf(action)).toMatchObject({
      Issue: "ENG-1 Fix login",
      Team: "Engineering (private)",
      Updated: "2026-12-05T10:00:00.000Z",
      "Sub-issues": "1",
      Effect: "The issue and its sub-issues are archived.",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueArchive")?.variables).toEqual({ id: "ENG-1" })
    expect(setup.fake.issues.get("issue-1")?.archivedAt).not.toBeNull()
    expect(setup.fake.issues.get("issue-3")?.archivedAt).not.toBeNull()
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      issue: { identifier: "ENG-1", archivedAt: expect.any(String) },
    })
  })

  it("stops when the issue was archived while the archive waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "archive_issue", { issue: "ENG-1" })
    const issue = setup.fake.issues.get("issue-1")
    if (issue === undefined) throw new Error("no issue-1")
    issue.archivedAt = "2026-12-09T10:00:00.000Z"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBe("the issue is already archived or in the trash")
    expect(setup.fake.calls("IssueArchive")).toEqual([])
  })

  it("shows at least 250 sub-issues when there are more", async () => {
    const setup = await linearSetup()
    await setup.ready()
    for (let index = 0; index < 250; index += 1) {
      setup.fake.issues.set(`bulk-${index}`, {
        id: `bulk-${index}`,
        identifier: `ENG-${1000 + index}`,
        title: `Bulk ${index}`,
        description: null,
        teamId: ENG.id,
        stateId: "state-eng-backlog",
        assigneeId: null,
        priority: 0,
        estimate: null,
        dueDate: null,
        projectId: null,
        cycleId: null,
        parentId: "issue-1",
        labelIds: [],
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        archivedAt: null,
        trashed: false,
        url: `https://linear.app/acme/issue/ENG-${1000 + index}/bulk`,
        creatorId: ANN.id,
      })
    }
    const action = await ask(setup, "archive_issue", { issue: "ENG-1" })
    expect(fieldsOf(action)["Sub-issues"]).toBe("at least 250")
  })

  it("asks before deleting an issue and its unarchived sub-issues", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "delete_issue", { issue: "ENG-1" })
    expect(setup.fake.calls("IssueDelete")).toEqual([])
    expect(action.preview.title).toBe("Delete this Linear issue?")
    expect(fieldsOf(action)).toMatchObject({
      Issue: "ENG-1 Fix login",
      "Sub-issues": "1",
      Effect:
        "The issue and its unarchived sub-issues move to the trash. Linear keeps them for 30 days, and you can restore them in Linear.",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueDelete")?.variables).toEqual({ id: "ENG-1" })
    expect(setup.fake.issues.get("issue-1")).toMatchObject({
      trashed: true,
      archivedAt: expect.any(String),
    })
    expect(setup.fake.issues.get("issue-3")).toMatchObject({
      trashed: true,
      archivedAt: expect.any(String),
    })
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      issue: { identifier: "ENG-1", trashed: true },
    })
  })
})
