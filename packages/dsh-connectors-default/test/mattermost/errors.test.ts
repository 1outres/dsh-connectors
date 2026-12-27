import { describe, expect, it } from "vitest"
import type { Injected } from "../fakes/fake-mattermost/index.js"
import { mattermostSetup, run } from "./support/setup"

const errorPath = "/api/v4/users/me/teams"

const cases: readonly { name: string; injection: Injected; expected: RegExp }[] = [
  {
    name: "400",
    injection: { status: 400, id: "api.error", message: "Bad request." },
    expected: /Mattermost: Bad request\./,
  },
  {
    name: "403",
    injection: {
      status: 403,
      id: "api.context.permissions.app_error",
      message: "You do not have the appropriate permissions.",
    },
    expected: /cannot do this, or its role does not allow it/,
  },
  {
    name: "404",
    injection: { status: 404, id: "app.team.get_by_name.app_error", message: "Team not found." },
    expected: /not found, or this account cannot see it/,
  },
  {
    name: "409",
    injection: { status: 409, id: "api.channel.conflict", message: "The channel changed." },
    expected: /conflicts with the current state \(The channel changed\.\)/,
  },
  {
    name: "413",
    injection: { status: 413, id: "api.file.too_large", message: "File is too large." },
    expected: /refused the file because it is larger than its limit/,
  },
  {
    name: "429",
    injection: {
      status: 429,
      id: "api.rate_limit",
      message: "Too many requests.",
      headers: { "retry-after": "7" },
    },
    expected: /too many requests\. Try again in 7 seconds\./,
  },
  {
    name: "503",
    injection: {
      status: 503,
      id: "api.server.busy",
      message: "The server is busy.",
      headers: { "retry-after": "7" },
    },
    expected: /server is busy\. Try again in 7 seconds\./,
  },
  {
    name: "500",
    injection: {
      status: 500,
      id: "api.context.internal_error.app_error",
      message: "Internal server error.",
    },
    expected: /Mattermost: Internal server error\./,
  },
  {
    name: "302",
    injection: {
      status: 302,
      headers: { location: "https://chat.example.com" },
    },
    expected: /answered with a redirect \(HTTP 302\) to https:\/\/chat\.example\.com/,
  },
  {
    name: "a 2xx response that is not JSON",
    injection: { status: 200, body: "<html>not Mattermost</html>", contentType: "text/html" },
    expected: /did not have the expected shape: it is not JSON/,
  },
  {
    name: "a 2xx response with the wrong shape",
    injection: { status: 200, body: JSON.stringify({ not: "a list" }) },
    expected: /did not have the expected shape: invalid_type/,
  },
]

describe("Mattermost errors", () => {
  it.each(cases)("maps  to a clear tool error", async (entry) => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.fail(errorPath, entry.injection)
    await expect(run(setup, "mattermost_list_teams", {})).rejects.toThrow(entry.expected)
  })

  it("marks a 401 from a tool call for a new token", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.fail(errorPath, {
      status: 401,
      id: "api.context.session_expired.app_error",
      message: "Invalid or expired session.",
    })
    await expect(run(setup, "mattermost_list_teams", {})).rejects.toThrow(
      /did not accept the token \(HTTP 401\)/,
    )
    expect(setup.connectionStore.list()[0]?.status).toBe("needs-reauth")
  })

  it("refuses an answer larger than 32 MiB", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.fail(errorPath, {
      status: 200,
      body: JSON.stringify({ data: "x".repeat(33 * 1024 * 1024) }),
    })
    await expect(run(setup, "mattermost_list_teams", {})).rejects.toThrow(/larger than 32 MiB/)
  })
})
