import { describe, expect, it } from "vitest"
import { ENG, OPS } from "./support/fake-linear"
import { approve, ask, dataOf, failureOf, fieldsOf, linearSetup, run } from "./support/setup"

describe("creating Linear labels", () => {
  it("asks first with the label facts and then creates it", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const before = setup.fake.labels.size
    const action = await ask(setup, "create_label", {
      name: "Needs review",
      team: "ENG",
      color: "#EB5757",
      description: "Waiting for a second look",
    })
    expect(setup.fake.calls("IssueLabelCreate")).toEqual([])
    expect(setup.fake.labels.size).toBe(before)
    expect(action.preview.title).toBe("Create a Linear label?")
    expect(fieldsOf(action)).toMatchObject({
      Name: "Needs review",
      Team: "Engineering (private)",
      Color: "#EB5757",
      Description: "Waiting for a second look",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueLabelCreate")?.variables).toEqual({
      input: {
        name: "Needs review",
        teamId: ENG.id,
        color: "#EB5757",
        description: "Waiting for a second look",
      },
    })
    const created = [...setup.fake.labels.values()].find((label) => label.name === "Needs review")
    expect(created).toMatchObject({
      name: "Needs review",
      color: "#EB5757",
      description: "Waiting for a second look",
      teamId: ENG.id,
    })
    const listed = await run(setup, "list_labels", { team: "ENG", query: "Needs" })
    expect(listed.text).toContain("Needs review")
    expect(dataOf(listed)).toMatchObject({
      labels: [
        {
          name: "Needs review",
          color: "#EB5757",
          description: "Waiting for a second look",
          team: { key: "ENG" },
        },
      ],
    })
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      label: { name: "Needs review", color: "#EB5757", team: { key: "ENG" } },
    })
  })

  it("leaves out the optional fields when they are not given", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "create_label", { name: "Triage", team: "OPS" })
    expect(action.preview.title).toBe("Create a Linear label?")
    expect(fieldsOf(action)).toMatchObject({
      Name: "Triage",
      Team: "Operations (public)",
      Color: "Linear's default",
      Description: "none",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueLabelCreate")?.variables).toEqual({
      input: { name: "Triage", teamId: OPS.id },
    })
  })

  it("refuses invalid label fields before asking", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const before = setup.ledger.list("b1").length
    await expect(ask(setup, "create_label", { name: "   ", team: "ENG" })).rejects.toThrow(
      "name must not be blank",
    )
    await expect(ask(setup, "create_label", { name: "x".repeat(81), team: "ENG" })).rejects.toThrow(
      "name must be at most 80 characters",
    )
    await expect(
      ask(setup, "create_label", { name: "Bug", team: "ENG", color: "red" }),
    ).rejects.toThrow("color must be a hex color like #EB5757")
    await expect(
      ask(setup, "create_label", {
        name: "Bug",
        team: "ENG",
        description: "x".repeat(256),
      }),
    ).rejects.toThrow("description must be at most 255 characters")
    expect(setup.ledger.list("b1")).toHaveLength(before)
    expect(setup.fake.calls("IssueLabelCreate")).toEqual([])
  })

  it("stops when the team was archived while the label waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "create_label", { name: "Triage", team: "ENG" })
    const team = setup.fake.teams.get(ENG.id)
    if (team === undefined) throw new Error("no engineering team")
    team.archivedAt = "2026-12-09T10:00:00.000Z"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBe("the team was archived since it was shown for approval")
    expect(setup.fake.calls("IssueLabelCreate")).toEqual([])
  })

  it("stops when who can see the team changed while the label waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "create_label", { name: "Triage", team: "ENG" })
    const team = setup.fake.teams.get(ENG.id)
    if (team === undefined) throw new Error("no engineering team")
    team.visibility = "public"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBe(
      "who can see the team changed since it was shown for approval; who can see the label changed",
    )
    expect(setup.fake.calls("IssueLabelCreate")).toEqual([])
  })

  it("creates the label in the approved team when a team key moves to another team", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "create_label", { name: "Triage", team: "ENG" })
    setup.fake.teams.set(ENG.id, { ...ENG, key: "ENG-OLD", memberIds: [...ENG.memberIds] })
    setup.fake.teams.set(OPS.id, { ...OPS, key: "ENG", memberIds: [...OPS.memberIds] })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("IssueLabelCreate")?.variables).toEqual({
      input: { name: "Triage", teamId: ENG.id },
    })
    const created = [...setup.fake.labels.values()].find((label) => label.name === "Triage")
    expect(created).toMatchObject({ teamId: ENG.id })
  })
})
