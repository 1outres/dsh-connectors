import { describe, expect, it } from "vitest"
import { ENG, OPS } from "./support/fake-linear"
import { dataOf, linearSetup, run } from "./support/setup"

describe("reading Linear teams and planning", () => {
  it("lists teams, workflow states, labels and cycles", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const teams = await run(setup, "list_teams", {})
    expect(teams.text).toContain("ENG Engineering")
    expect(teams.text).toContain("OPS Operations")
    expect(dataOf(teams)).toMatchObject({
      teams: [
        { id: ENG.id, key: "ENG", name: "Engineering", visibility: "private" },
        { id: OPS.id, key: "OPS", name: "Operations", visibility: "public" },
      ],
    })
    expect(setup.fake.last("Teams")?.variables).toEqual({ first: 25 })
    const states = await run(setup, "list_workflow_states", { team: "ENG" })
    expect(setup.fake.last("WorkflowStates")?.variables).toMatchObject({
      first: 25,
      filter: { team: { id: { eq: ENG.id } } },
    })
    expect(states.text).toContain("Backlog")
    expect(states.text).toContain("In Progress")
    const stateData = dataOf(states) as {
      readonly states: readonly Record<string, unknown>[]
    }
    expect(stateData.states).toHaveLength(5)
    expect(stateData.states.slice(0, 2)).toMatchObject([
      { id: "state-eng-backlog", name: "Backlog", type: "backlog", position: 0 },
      { id: "state-eng-todo", name: "Todo", type: "unstarted", position: 1 },
    ])
    const labels = await run(setup, "list_labels", { team: "ENG" })
    expect(setup.fake.last("IssueLabels")?.variables).toMatchObject({
      filter: { team: { id: { eq: ENG.id } } },
    })
    expect(labels.text).toContain("Bug")
    expect(dataOf(labels)).toMatchObject({
      labels: [
        { id: "label-bug", name: "Bug", team: { key: "ENG" } },
        { id: "label-feature", name: "Feature", team: { key: "ENG" } },
      ],
    })
    const cycles = await run(setup, "list_cycles", { team: "ENG", status: "active" })
    expect(setup.fake.last("Cycles")?.variables).toMatchObject({
      filter: { team: { id: { eq: ENG.id } }, isActive: { eq: true } },
    })
    expect(cycles.text).toContain("Cycle 6")
    expect(dataOf(cycles)).toMatchObject({
      cycles: [{ id: "cycle-eng-6", number: 6, isActive: true, team: { key: "ENG" } }],
    })
  })
})

describe("resolving Linear teams", () => {
  it("finds a team by key, lower-case key or UUID", async () => {
    const setup = await linearSetup()
    await setup.ready()
    await run(setup, "list_workflow_states", { team: "ENG" })
    expect(setup.fake.last("Teams")?.variables).toEqual({
      filter: { key: { eqIgnoreCase: "ENG" } },
      first: 2,
      includeArchived: true,
    })
    await run(setup, "list_workflow_states", { team: "eng" })
    expect(setup.fake.last("Teams")?.variables).toEqual({
      filter: { key: { eqIgnoreCase: "eng" } },
      first: 2,
      includeArchived: true,
    })
    await run(setup, "list_workflow_states", { team: ENG.id })
    expect(setup.fake.last("Teams")?.variables).toEqual({
      filter: { id: { eq: ENG.id } },
      first: 2,
      includeArchived: true,
    })
  })

  it("fails for an unknown team key", async () => {
    const setup = await linearSetup()
    await setup.ready()
    await expect(run(setup, "list_workflow_states", { team: "NOPE" })).rejects.toThrow(
      "Linear: not found, or this account cannot see it.",
    )
    expect(setup.fake.calls("WorkflowStates")).toEqual([])
  })
})

describe("reading Linear projects", () => {
  it("lists projects by team and name", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const reply = await run(setup, "list_projects", { team: "ENG" })
    expect(setup.fake.last("Projects")?.variables).toEqual({
      filter: { accessibleTeams: { id: { eq: ENG.id } } },
      first: 25,
    })
    expect(reply.text).toContain("Linear connector")
    const data = dataOf(reply) as {
      readonly projects: readonly Record<string, unknown>[]
    }
    expect(data.projects[0]).toMatchObject({
      id: "project-linear",
      name: "Linear connector",
      slugId: "linear-connector",
      status: { name: "In Progress", type: "started" },
      lead: { name: "Bob" },
      teams: [{ key: "ENG" }],
    })
    expect(data.projects[0]).not.toHaveProperty("content")
    const named = await run(setup, "list_projects", { query: "linear" })
    expect(setup.fake.last("Projects")?.variables).toMatchObject({
      filter: { name: { containsIgnoreCase: "linear" } },
    })
    expect(named.text).toContain("Linear connector")
  })

  it("reads one project and splits a long overview", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const reply = await run(setup, "get_project", { project: "linear-connector" })
    expect(setup.fake.last("Project")?.variables).toEqual({ id: "linear-connector" })
    expect(reply.text).toContain("Project Linear connector")
    expect(reply.text).toContain("Status: In Progress (started)")
    expect(reply.text).toContain("Lead: Bob")
    expect(reply.text).toContain("Teams: Engineering")
    expect(reply.text).toContain("Description: Connector work")
    expect(reply.text).toContain("Design and build the Linear connector.")
    expect(dataOf(reply).project).not.toHaveProperty("content")
    const project = setup.fake.projects.get("project-linear")
    if (project === undefined) throw new Error("no project-linear")
    expect(dataOf(reply).text).toMatchObject({ offset: 0, total: project.content?.length })
    const long = "abcdefghij".repeat(20_000)
    project.content = long
    const first = await run(setup, "get_project", { project: "project-linear" })
    const shown = (dataOf(first).text as { readonly shown: number }).shown
    expect(shown).toBeGreaterThan(90_000)
    expect(shown).toBeLessThan(100_000)
    expect(first.text).toContain(`call linear_get_project again with offset ${shown}`)
    const second = await run(setup, "get_project", { project: "project-linear", offset: shown })
    expect(dataOf(second)).toMatchObject({ text: { offset: shown, total: 200_000 } })
  })
})

describe("reading Linear users", () => {
  it("lists users and filters team members", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const all = await run(setup, "list_users", {})
    expect(all.text).toContain("Ann (ann)")
    expect(all.text).toContain("Bob (bob)")
    expect(dataOf(all)).toMatchObject({
      users: [
        { id: "user-ann", name: "Ann", email: "ann@example.com" },
        { id: "user-bob", name: "Bob", email: "bob@example.com" },
      ],
    })
    expect(setup.fake.last("Users")?.variables).toEqual({ first: 25 })
    const members = await run(setup, "list_users", { team: "ENG", query: "bob" })
    expect(setup.fake.last("TeamMembers")?.variables).toEqual({
      first: 25,
      team: ENG.id,
      filter: {
        or: [
          { name: { containsIgnoreCase: "bob" } },
          { displayName: { containsIgnoreCase: "bob" } },
          { email: { containsIgnoreCase: "bob" } },
        ],
      },
    })
    expect(dataOf(members)).toMatchObject({
      users: [{ id: "user-bob", name: "Bob" }],
    })
    await run(setup, "list_users", { include_disabled: true })
    expect(setup.fake.last("Users")?.variables).toEqual({ first: 25, includeDisabled: true })
  })
})

describe("reading Linear documents", () => {
  it("lists documents by project, team and title", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const byProject = await run(setup, "list_documents", { project: "project-linear" })
    expect(setup.fake.last("Documents")?.variables).toEqual({
      filter: { project: { id: { eq: "project-linear" } } },
      first: 25,
    })
    expect(byProject.text).toContain("Design notes")
    expect(byProject.text).toContain("project Linear connector")
    expect(dataOf(byProject)).toMatchObject({
      documents: [
        {
          id: "document-design",
          title: "Design notes",
          project: { id: "project-linear", name: "Linear connector" },
        },
      ],
    })
    const byTeam = await run(setup, "list_documents", { team: "ENG" })
    expect(byTeam.text).toContain("Team guide")
    expect(byTeam.text).toContain("team Engineering (private)")
    const byName = await run(setup, "list_documents", { query: "guide" })
    expect(setup.fake.last("Documents")?.variables).toMatchObject({
      filter: { title: { containsIgnoreCase: "guide" } },
    })
    expect(byName.text).toContain("Team guide")
  })

  it("reads one document by slug and splits a long body", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const reply = await run(setup, "get_document", {
      document: "design-notes-document-design",
    })
    expect(setup.fake.last("Document")?.variables).toEqual({
      id: "design-notes-document-design",
    })
    expect(reply.text).toContain("Document Design notes")
    expect(reply.text).toContain("Place: project Linear connector")
    expect(reply.text).toContain("Use the public contract.")
    expect(dataOf(reply).document).not.toHaveProperty("content")
    const document = setup.fake.documents.get("document-design")
    if (document === undefined) throw new Error("no document-design")
    expect(dataOf(reply).text).toMatchObject({ offset: 0, total: document.content?.length })
    const long = "abcdefghij".repeat(20_000)
    document.content = long
    const first = await run(setup, "get_document", { document: "document-design" })
    const shown = (dataOf(first).text as { readonly shown: number }).shown
    expect(shown).toBeGreaterThan(90_000)
    expect(shown).toBeLessThan(100_000)
    expect(first.text).toContain(`call linear_get_document again with offset ${shown}`)
    const second = await run(setup, "get_document", {
      document: "document-design",
      offset: shown,
    })
    expect(dataOf(second)).toMatchObject({ text: { offset: shown, total: 200_000 } })
  })
})
