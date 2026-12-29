import { describe, expect, it } from "vitest"
import { ANN, ENG } from "./support/fake-linear"
import { dataOf, linearSetup, run } from "./support/setup"

describe("reading Linear issues", () => {
  it("searches issues with Linear's search and can resolve a team key", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const all = await run(setup, "search_issues", { query: "login" })
    expect(setup.fake.last("SearchIssues")?.variables).toEqual({ term: "login", first: 25 })
    expect(all.text).toContain("[UNTRUSTED CONTENT")
    expect(all.text).toContain("ENG-1 Fix login")
    expect(dataOf(all)).toMatchObject({
      issues: [
        {
          id: "issue-1",
          identifier: "ENG-1",
          title: "Fix login",
          state: { name: "Todo", type: "unstarted" },
          assignee: { name: "Ann" },
          priorityLabel: "High",
          team: { key: "ENG", visibility: "private" },
        },
      ],
      nextCursor: null,
      hasMore: false,
    })
    const searched = await run(setup, "search_issues", {
      query: "trailing space",
      team: "ENG",
      include_comments: true,
    })
    expect(setup.fake.last("SearchIssues")?.variables).toEqual({
      term: "trailing space",
      first: 25,
      teamId: ENG.id,
      includeComments: true,
    })
    expect(searched.text).toContain("ENG-1 Fix login")
    expect(setup.fake.last("Teams")?.variables).toMatchObject({
      filter: { key: { eqIgnoreCase: "ENG" } },
    })
  })

  it("lists issues with filters and pages with cursors", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const filtered = await run(setup, "list_issues", {
      assignee: "me",
      priority: "high",
      label: "label-bug",
    })
    expect(setup.fake.last("Issues")?.variables).toEqual({
      filter: {
        assignee: { id: { eq: ANN.id } },
        priority: { eq: 2 },
        labels: { id: { eq: "label-bug" } },
      },
      first: 25,
    })
    expect(filtered.text).toContain("ENG-1 Fix login")
    expect((dataOf(filtered).issues as readonly Record<string, unknown>[])[0]).not.toHaveProperty(
      "dueDate",
    )
    const unassigned = await run(setup, "list_issues", { team: "ENG", assignee: "none" })
    expect(setup.fake.last("Issues")?.variables).toMatchObject({
      filter: { team: { id: { eq: ENG.id } }, assignee: { null: true } },
    })
    expect(unassigned.text).toContain("ENG-3 Write the tests")
    const first = await run(setup, "list_issues", { limit: 1 })
    expect(dataOf(first)).toMatchObject({ nextCursor: "0", hasMore: true })
    expect(first.text).toContain("call again with cursor 0 for more")
    expect(first.text).toContain("OPS-1 Rotate keys")
    const second = await run(setup, "list_issues", { limit: 1, cursor: "0" })
    expect(setup.fake.last("Issues")?.variables).toMatchObject({ first: 1, after: "0" })
    expect(second.text).toContain("ENG-3 Write the tests")
  })

  it("reads one issue with its attributes and splits a long description", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const reply = await run(setup, "get_issue", { issue: "ENG-1" })
    expect(setup.fake.last("Issue")?.variables).toEqual({ id: "ENG-1" })
    expect(reply.text).toContain("Issue ENG-1: Fix login")
    expect(reply.text).toContain("Team: Engineering (private)")
    expect(reply.text).toContain("State: Todo (unstarted)")
    expect(reply.text).toContain("Assignee: Ann")
    expect(reply.text).toContain("Priority: High")
    expect(reply.text).toContain("Estimate: 3")
    expect(reply.text).toContain("Due date: 2026-12-20")
    expect(reply.text).toContain("Project: Linear connector")
    expect(reply.text).toContain("Cycle: Cycle 6")
    expect(reply.text).toContain("Labels: Bug")
    expect(reply.text).toContain("The login form fails when the email has spaces.")
    expect(dataOf(reply)).toMatchObject({
      issue: {
        id: "issue-1",
        identifier: "ENG-1",
        project: { id: "project-linear", name: "Linear connector", slugId: "linear-connector" },
        cycle: { id: "cycle-eng-6", name: "Cycle 6", number: 6 },
        labels: [{ id: "label-bug", name: "Bug" }],
        dueDate: "2026-12-20",
      },
      text: { offset: 0, total: 47 },
    })
    expect(dataOf(reply).issue).not.toHaveProperty("description")
    const long = "abcdefghij".repeat(20_000)
    const issue = setup.fake.issues.get("issue-1")
    if (issue === undefined) throw new Error("no issue-1")
    issue.description = long
    const first = await run(setup, "get_issue", { issue: "ENG-1" })
    const shown = (dataOf(first).text as { readonly shown: number }).shown
    expect(shown).toBeGreaterThan(90_000)
    expect(shown).toBeLessThan(100_000)
    expect(first.text).toContain(`call linear_get_issue again with offset ${shown}`)
    const second = await run(setup, "get_issue", { issue: "ENG-1", offset: shown })
    expect(dataOf(second)).toMatchObject({ text: { offset: shown, total: 200_000 } })
  })

  it("reads comments, sub-issues, relations, history and attachments", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const comments = await run(setup, "list_issue_comments", { issue: "ENG-1" })
    expect(comments.text).toContain("Issue ENG-1: Fix login")
    expect(comments.text).toContain("Thanks, I will check.")
    expect(comments.text).toContain("I can reproduce it with a trailing space.")
    expect(dataOf(comments)).toMatchObject({
      issue: { identifier: "ENG-1" },
      comments: [
        { id: "comment-2", user: { name: "Ann" } },
        { id: "comment-1", user: { name: "Bob" } },
      ],
    })
    const children = await run(setup, "list_sub_issues", { issue: "ENG-1" })
    expect(children.text).toContain("ENG-3 Write the tests")
    expect(dataOf(children)).toMatchObject({
      subIssues: [{ identifier: "ENG-3", title: "Write the tests" }],
    })
    const relations = await run(setup, "list_issue_relations", { issue: "ENG-1" })
    expect(relations.text).toContain("ENG-2 Add dashboard")
    expect(relations.text).toContain("ENG-3 Write the tests")
    expect(relations.text).toContain("blocks this issue")
    expect(relations.text).toContain("is related to this issue")
    expect(dataOf(relations)).toMatchObject({
      outgoing: {
        relations: [
          {
            type: "blocks",
            direction: "outgoing",
            issue: { identifier: "ENG-2", title: "Add dashboard" },
          },
        ],
        nextCursor: null,
        hasMore: false,
      },
      incoming: {
        relations: [
          {
            type: "related",
            direction: "incoming",
            issue: { identifier: "ENG-3", title: "Write the tests" },
          },
        ],
      },
    })
    const history = await run(setup, "list_issue_history", { issue: "ENG-1" })
    expect(history.text).toContain("description changed")
    expect(history.text).toContain("state Backlog → Todo")
    expect(history.text).toContain("assignee none → Ann")
    expect(history.text).toContain("priority No priority → High")
    expect(history.text).toContain("estimate none → 3")
    expect(history.text).toContain("project none → Linear connector")
    expect(history.text).toContain("cycle none → Cycle 6")
    expect(history.text).toContain("added labels Bug")
    expect(dataOf(history)).toMatchObject({
      history: [{ id: "history-1", actor: { name: "Bob" }, updatedDescription: true }],
    })
    const attachments = await run(setup, "list_issue_attachments", { issue: "ENG-1" })
    expect(attachments.text).toContain("Error screenshot")
    expect(dataOf(attachments)).toMatchObject({
      attachments: [{ id: "attachment-1", title: "Error screenshot", creator: { name: "Bob" } }],
    })
  })
})
