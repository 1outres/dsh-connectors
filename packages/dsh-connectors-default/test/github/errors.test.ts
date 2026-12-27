import { describe, expect, it } from "vitest"
import type { LedgerAction } from "../support/harness"
import { FULL, standardRepo } from "./support/fixtures"
import { failureOf, githubSetup } from "./support/setup"

async function fixtureSetup() {
  const setup = await githubSetup()
  standardRepo(setup.fake)
  await setup.ready()
  return setup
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

function failureOfAction(action: LedgerAction): string {
  expect(action.status.state).toBe("failed")
  return failureOf(action) ?? ""
}

describe("GitHub errors", () => {
  it("turns a 404 into a clear not-found message", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 404,
      message: "Not Found",
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "GitHub did not find it, or this token cannot see it.",
    )
  })

  it("turns a 403 with accepted permissions into the needed permissions", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 403,
      message: "Resource not accessible by personal access token",
      headers: { "x-accepted-github-permissions": "issues=write; pull_requests=write" },
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "This token lacks the permission GitHub requires for this request. It needs: issues=write; pull_requests=write.",
    )
  })

  it("turns a 403 SAML message into an SSO instruction", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 403,
      message: "Resource protected by organization SAML enforcement",
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "GitHub requires SSO authorization for this organization.",
    )
  })

  it("turns archived and protected-branch messages into their own instructions", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 403,
      message: "Repository was archived so it is read-only.",
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "This repository is archived, so it is read-only.",
    )
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 403,
      message: "protected branch hooks declined this change",
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "GitHub refused this change because of branch protection (HTTP 403): protected branch hooks declined this change.",
    )
  })

  it("tells when the rate limit is reached and when to try again", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 403,
      message: "API rate limit exceeded",
      headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1767225600" },
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "GitHub's rate limit is reached. Try again after 2026-01-01T00:00:00.000Z.",
    )
  })

  it("turns a 429 with retry-after into a wait", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 429,
      message: "Too many requests",
      headers: { "retry-after": "30" },
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "GitHub is limiting requests. Try again in 30 seconds.",
    )
  })

  it("turns a 5xx into a temporary problem", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 502,
      message: "Bad gateway",
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "GitHub answered HTTP 502: Bad gateway. Try again later; GitHub may be having a temporary problem.",
    )
  })

  it("turns a redirect into the address to use", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 302,
      headers: { location: "https://github.example.com/repositories/1" },
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "GitHub answered with a redirect (HTTP 302) to https://github.example.com/repositories/1. Check the GitHub API URL of this account.",
    )
  })

  it("rejects the account when GitHub answers 401", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "GET",
      path: `/repos/${FULL}`,
      status: 401,
      message: "Bad credentials",
    })
    await expect(setup.run("get_repository", { repository: FULL })).rejects.toThrow(
      "GitHub did not accept the token (HTTP 401). The token may be wrong, expired, or revoked. Connect it again in the connector settings.",
    )
    expect(setup.connectionStore.list()[0]).toMatchObject({
      status: "needs-reauth",
      statusReason: { en: "the key was refused" },
    })
  })

  it("turns a 409 into a conflict", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "POST",
      path: `/repos/${FULL}/issues/1/comments`,
      status: 409,
      message: "Conflict",
    })
    const actionId = await pending(setup, "create_comment", {
      repository: FULL,
      number: 1,
      body: "A conflict.",
    })
    const action = await setup.approve(actionId)
    expect(failureOfAction(action)).toBe("GitHub reported a conflict (HTTP 409): Conflict.")
  })

  it("turns a 422 into the validation messages", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "POST",
      path: `/repos/${FULL}/issues`,
      status: 422,
      body: {
        message: "Validation Failed",
        errors: [{ field: "title", code: "missing_field" }],
      },
    })
    const actionId = await pending(setup, "create_issue", {
      repository: FULL,
      title: "A valid title",
    })
    const action = await setup.approve(actionId)
    expect(failureOfAction(action)).toBe(
      "GitHub refused the input (HTTP 422): Validation Failed; title: missing_field.",
    )
  })

  it("turns a 405 merge failure into a merge-unavailable message", async () => {
    const setup = await fixtureSetup()
    setup.fake.failNext({
      method: "PUT",
      path: `/repos/${FULL}/pulls/3/merge`,
      status: 405,
      message: "Pull Request is not mergeable",
    })
    const actionId = await pending(setup, "merge_pull_request", {
      repository: FULL,
      number: 3,
    })
    const action = await setup.approve(actionId)
    expect(failureOfAction(action)).toBe(
      "GitHub could not merge this pull request (HTTP 405): Pull Request is not mergeable.",
    )
  })
})
