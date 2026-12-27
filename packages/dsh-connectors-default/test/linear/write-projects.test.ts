import { describe, expect, it } from "vitest"
import { ENG } from "./support/fake-linear"
import { approve, ask, failureOf, fieldsOf, linearSetup } from "./support/setup"

describe("creating Linear projects", () => {
  it("asks with the project facts and then creates it", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const content = "Overview https://linear.app/acme/profiles/ann"
    const action = await ask(setup, "create_project", {
      name: "Launch",
      teams: ["ENG"],
      description: "New project",
      content,
      lead: "me",
      priority: "high",
      start_date: "2027-01-01",
      target_date: "2027-02-01",
    })
    expect(setup.fake.calls("ProjectCreate")).toEqual([])
    expect(action.preview.title).toBe("Create a Linear project?")
    expect(action.preview.body).toBe(content)
    expect(fieldsOf(action)).toMatchObject({
      Name: "Launch",
      Teams: "Engineering (private)",
      Lead: "Ann",
      Priority: "High",
      Start: "2027-01-01",
      Target: "2027-02-01",
      Description: "New project",
      "Mentions (notified)": "https://linear.app/acme/profiles/ann",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("ProjectCreate")?.variables).toEqual({
      input: {
        name: "Launch",
        teamIds: ["team-eng"],
        description: "New project",
        content,
        leadId: "user-ann",
        priority: 2,
        startDate: "2027-01-01",
        targetDate: "2027-02-01",
      },
    })
    const created = [...setup.fake.projects.values()].find((project) => project.name === "Launch")
    expect(created).toMatchObject({
      description: "New project",
      content,
      leadId: "user-ann",
      priority: 2,
      startDate: "2027-01-01",
      targetDate: "2027-02-01",
      teamIds: ["team-eng"],
    })
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      project: { name: "Launch", teams: [{ key: "ENG" }] },
    })
  })

  it("stops when who can see a team changed while the project waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "create_project", { name: "Launch", teams: ["ENG"] })
    const team = setup.fake.teams.get(ENG.id)
    if (team === undefined) throw new Error("no engineering team")
    team.visibility = "public"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBe(
      "who can see a team changed since the project was shown for approval; who can see the project changed",
    )
    expect(setup.fake.calls("ProjectCreate")).toEqual([])
  })
})

describe("changing Linear projects", () => {
  it("asks with the changed facts and then updates the project", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const content = "New overview https://linear.app/acme/profiles/ann"
    const action = await ask(setup, "update_project", {
      project: "linear-connector",
      name: "Linear connector 2",
      description: "New desc",
      content,
      lead: null,
      priority: "low",
      start_date: null,
      target_date: "2027-03-01",
      teams: ["ENG", "OPS"],
    })
    expect(setup.fake.calls("ProjectUpdate")).toEqual([])
    expect(action.preview.title).toBe("Change this Linear project?")
    expect(action.preview.body).toBe(content)
    expect(fieldsOf(action)).toMatchObject({
      Project: "Linear connector",
      Name: "Linear connector → Linear connector 2",
      Description: "Connector work → New desc",
      Overview: "current → replaced",
      Lead: "Bob → nobody",
      Priority: "High → Low",
      Start: "2026-12-01 → none",
      Target: "2026-12-31 → 2027-03-01",
      Teams: "Engineering → Engineering, Operations",
      "Mentions (notified)": "https://linear.app/acme/profiles/ann",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("ProjectUpdate")?.variables).toEqual({
      id: "project-linear",
      input: {
        name: "Linear connector 2",
        description: "New desc",
        content,
        leadId: null,
        priority: 4,
        startDate: null,
        targetDate: "2027-03-01",
        teamIds: ["team-eng", "team-ops"],
      },
    })
    expect(setup.fake.projects.get("project-linear")).toMatchObject({
      name: "Linear connector 2",
      description: "New desc",
      content,
      leadId: null,
      priority: 4,
      startDate: null,
      targetDate: "2027-03-01",
      teamIds: ["team-eng", "team-ops"],
    })
  })

  it("stops when the project changed while the update waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "update_project", {
      project: "linear-connector",
      name: "Renamed",
    })
    const project = setup.fake.projects.get("project-linear")
    if (project === undefined) throw new Error("no project-linear")
    project.updatedAt = "2026-12-09T10:00:00.000Z"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("the project changed since it was shown for approval")
    expect(setup.fake.calls("ProjectUpdate")).toEqual([])
  })

  it("refuses to clear a project overview with an empty string", async () => {
    const setup = await linearSetup()
    await setup.ready()
    await expect(
      ask(setup, "update_project", { project: "linear-connector", content: "   " }),
    ).rejects.toThrow(
      "content must not be blank; Linear does not clear a project overview with an empty string",
    )
  })
})

describe("deleting Linear projects", () => {
  it("asks before moving a project to the trash", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "delete_project", { project: "linear-connector" })
    expect(setup.fake.calls("ProjectDelete")).toEqual([])
    expect(action.preview.title).toBe("Move this Linear project to the trash?")
    expect(fieldsOf(action)).toMatchObject({
      Project: "Linear connector",
      Status: "In Progress",
      Lead: "Bob",
      Teams: "Engineering",
      Updated: "2026-12-05T10:00:00.000Z",
      Effect:
        "The project moves to the trash. Linear keeps it for 30 days, and you can restore it in Linear.",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("ProjectDelete")?.variables).toEqual({ id: "project-linear" })
    expect(setup.fake.projects.get("project-linear")).toMatchObject({
      trashed: true,
      archivedAt: expect.any(String),
    })
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      project: { name: "Linear connector", trashed: true },
    })
  })
})
