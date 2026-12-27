import { describe, expect, it } from "vitest"
import { ENG } from "./support/fake-linear"
import { approve, ask, failureOf, fieldsOf, linearSetup } from "./support/setup"

describe("adding comments to Linear issues", () => {
  it("shows who is notified and then adds the comment", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const body = "Hello Bob at https://linear.app/acme/profiles/bob"
    const action = await ask(setup, "add_comment", { issue: "ENG-1", body })
    expect(setup.fake.calls("CommentCreate")).toEqual([])
    expect(action.preview.title).toBe("Add a comment to this Linear issue?")
    expect(action.preview.body).toBe(body)
    expect(fieldsOf(action)).toMatchObject({
      Issue: "ENG-1 Fix login",
      Team: "Engineering (private)",
      "Mentions (notified)": "https://linear.app/acme/profiles/bob",
      Notifies: "Linear notifies the issue's subscribers and the people mentioned in the comment.",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(setup.fake.last("CommentCreate")?.variables).toEqual({
      input: { issueId: "issue-1", body },
    })
    const added = [...setup.fake.comments.values()].find((comment) => comment.body === body)
    expect(added).toMatchObject({ issueId: "issue-1", userId: "user-ann" })
    expect(done.status.state === "succeeded" ? done.status.result : undefined).toMatchObject({
      comment: { body, user: { name: "Ann" } },
      issue: { identifier: "ENG-1" },
    })
  })

  it("stops when who can see the issue changed while the comment waited", async () => {
    const setup = await linearSetup()
    await setup.ready()
    const action = await ask(setup, "add_comment", { issue: "ENG-1", body: "Hello" })
    const team = setup.fake.teams.get(ENG.id)
    if (team === undefined) throw new Error("no engineering team")
    team.visibility = "public"
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBe("who can see the issue changed since it was shown for approval")
    expect(setup.fake.calls("CommentCreate")).toEqual([])
  })
})
