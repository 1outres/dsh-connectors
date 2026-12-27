import { describe, expect, it } from "vitest"
import { ENG } from "./support/fake-linear"
import { approve, ask, failureOf, fieldsOf, linearSetup } from "./support/setup"

describe("creating Linear documents", () => {
  it("asks before creating a document in each kind of place", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const cases = [
      {
        title: "Team page",
        args: { team: "ENG" },
        input: { teamId: "team-eng" },
        place: "team Engineering (private)",
        visible: "the people who can see the place above",
      },
      {
        title: "Project page",
        args: { project: "project-linear" },
        input: { projectId: "project-linear" },
        place: "project Linear connector (teams: Engineering private)",
        visible: "the people who can see the place above",
      },
      {
        title: "Issue page",
        args: { issue: "ENG-1" },
        input: { issueId: "issue-1" },
        place: "issue ENG-1 (team Engineering private)",
        visible: "the people who can see the place above",
      },
      {
        title: "Sub page",
        args: { parent_document: "document-design" },
        input: { parentDocumentId: "document-design" },
        place: "under Design notes (project Linear connector)",
        visible: "the people who can see the place above",
      },
      {
        title: "Personal page",
        args: { personal: true },
        input: { personalUserId: "user-ann" },
        place: "personal (only you)",
        visible: "only you",
      },
    ]
    for (const entry of cases) {
      const before = setup.fake.calls("DocumentCreate").length
      const action = await ask(setup, "create_document", {
        title: entry.title,
        content: "Body",
        ...entry.args,
      })
      expect(setup.fake.calls("DocumentCreate")).toHaveLength(before)
      expect(action.preview.title).toBe("Create a Linear document?")
      expect(action.preview.body).toBe("Body")
      expect(fieldsOf(action)).toMatchObject({
        Title: entry.title,
        Place: entry.place,
        "Visible to": entry.visible,
      })
      const done = await approve(setup, action.id)
      expect(done.status.state).toBe("succeeded")
      expect(setup.fake.last("DocumentCreate")?.variables).toEqual({
        input: {
          title: entry.title,
          content: "Body",
          ...entry.input,
        },
      })
      expect(
        [...setup.fake.documents.values()].find((document) => document.title === entry.title),
      ).toMatchObject({ title: entry.title, content: "Body", ...entry.input })
      expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
        document: { title: entry.title },
      })
    }
  })

  it("requires exactly one place", async () => {
    const setup = await linearSetup()
    await setup.ready()
    await expect(
      ask(setup, "create_document", { title: "Nowhere", content: "Body" }),
    ).rejects.toThrow("give exactly one of team, project, issue, parent_document or personal")
    await expect(
      ask(setup, "create_document", {
        title: "Too many",
        content: "Body",
        team: "ENG",
        project: "project-linear",
      }),
    ).rejects.toThrow("give exactly one of team, project, issue, parent_document or personal")
  })

  it("stops when who can see the team changed while the document waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "create_document", {
      title: "Team page",
      content: "Body",
      team: "ENG",
    })
    const team = setup.fake.teams.get(ENG.id)
    if (team === undefined) throw new Error("no engineering team")
    team.visibility = "public"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBe(
      "who can see the team changed since it was shown for approval; who can see the document changed",
    )
    expect(setup.fake.calls("DocumentCreate")).toEqual([])
  })
})

describe("changing Linear documents", () => {
  it("asks with the changed facts and then updates the document", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const content = "New body https://linear.app/acme/profiles/ann"
    const action = await ask(setup, "update_document", {
      document: "design-notes-document-design",
      title: "Design notes 2",
      content,
    })
    expect(setup.fake.calls("DocumentUpdate")).toEqual([])
    expect(action.preview.title).toBe("Change this Linear document?")
    expect(action.preview.body).toBe(content)
    expect(fieldsOf(action)).toMatchObject({
      Document: "Design notes",
      Place: "project Linear connector",
      Title: "Design notes → Design notes 2",
      Body: "current → replaced",
      "Mentions (notified)": "https://linear.app/acme/profiles/ann",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("DocumentUpdate")?.variables).toEqual({
      id: "document-design",
      input: { title: "Design notes 2", content },
    })
    expect(setup.fake.documents.get("document-design")).toMatchObject({
      title: "Design notes 2",
      content,
    })
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      document: { id: "document-design", title: "Design notes 2" },
    })
  })

  it("stops when the document changed while the update waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "update_document", {
      document: "document-design",
      title: "Design notes 2",
    })
    const document = setup.fake.documents.get("document-design")
    if (document === undefined) throw new Error("no document-design")
    document.updatedAt = "2026-12-09T10:00:00.000Z"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("the document changed since it was shown for approval")
    expect(setup.fake.calls("DocumentUpdate")).toEqual([])
  })

  it("refuses to clear a document body with an empty string", async () => {
    const setup = await linearSetup()
    await setup.ready()
    await expect(
      ask(setup, "update_document", { document: "document-design", content: "   " }),
    ).rejects.toThrow(
      "content must not be blank; Linear does not clear a document body with an empty string",
    )
  })
})

describe("deleting Linear documents", () => {
  it("asks before moving a document to the trash", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "delete_document", {
      document: "design-notes-document-design",
    })
    expect(setup.fake.calls("DocumentDelete")).toEqual([])
    expect(action.preview.title).toBe("Move this Linear document to the trash?")
    expect(fieldsOf(action)).toMatchObject({
      Document: "Design notes",
      Place: "project Linear connector",
      Updated: "2026-12-04T10:00:00.000Z",
      Effect:
        "The document and its sub-documents move to the trash. Linear keeps them for 30 days, and you can restore them in Linear.",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("DocumentDelete")?.variables).toEqual({ id: "document-design" })
    expect(setup.fake.documents.get("document-design")).toMatchObject({
      trashed: true,
      archivedAt: expect.any(String),
    })
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      document: { id: "document-design", trashed: true },
    })
  })
})
