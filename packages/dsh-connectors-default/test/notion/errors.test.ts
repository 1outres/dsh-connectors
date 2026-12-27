import { describe, expect, it } from "vitest"
import { approve, ask, failureOf, notionSetup, run } from "./support/setup"

describe("Notion errors", () => {
  it("reports a rejected token with its request id", async () => {
    const setup = await notionSetup()
    await setup.ready()
    setup.fake.fail("/v1/search", {
      status: 401,
      code: "unauthorized",
      message: "API token is invalid.",
      requestId: "req-401",
    })
    const error = await run(setup, "search", {}).then(
      () => undefined,
      (problem: unknown) => problem,
    )
    expect(String(error)).toContain(
      "Notion did not accept the token (HTTP 401: API token is invalid.)",
    )
    expect(String(error)).toContain("req-401")
    await expect(run(setup, "search", {})).rejects.toThrow("no account")
  })

  it("reports 429 with Retry-After and 409 as a conflict", async () => {
    const setup = await notionSetup()
    await setup.ready()
    setup.fake.fail("/v1/search", {
      status: 429,
      code: "rate_limited",
      message: "Too fast.",
      headers: { "Retry-After": "7" },
      additionalData: { rate_limit_reason: "public_api_request_rate_limit" },
    })
    await expect(run(setup, "search", {})).rejects.toThrow(
      "Notion rate-limited this request (HTTP 429: Too fast.) [public_api_request_rate_limit]. Try again in 7 seconds.",
    )
    setup.fake.fail("/v1/search", {
      status: 409,
      code: "conflict_error",
      message: "Conflict occurred.",
    })
    await expect(run(setup, "search", {})).rejects.toThrow("Notion found a conflict")
  })

  it("explains a 404 as a missing item or missing share", async () => {
    const setup = await notionSetup()
    await setup.ready()
    setup.fake.fail("/v1/pages/missing", {
      status: 404,
      code: "object_not_found",
      message: "Could not find page.",
    })
    await expect(run(setup, "get_page_properties", { page_id: "missing" })).rejects.toThrow(
      "Share the page or database with the connection.",
    )
  })

  it("passes a validation error through with Notion's reason", async () => {
    const setup = await notionSetup()
    await setup.ready()
    setup.fake.fail("/v1/search", {
      status: 400,
      code: "validation_error",
      message: "body.filter failed validation.",
    })
    await expect(run(setup, "search", {})).rejects.toThrow(
      "Notion could not accept the request: body.filter failed validation.",
    )
  })

  it("does not retry a write that returned 503", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const parent = setup.fake.addPage({
      title: "Parent",
      parent: { type: "workspace", workspace: true },
    })
    setup.fake.fail("POST /v1/pages", {
      status: 503,
      code: "service_unavailable",
      message: "The change was saved, but the response could not be built in time.",
      additionalData: { retry_guidance: ["Read the object again to confirm the saved change."] },
    })
    const action = await ask(setup, "create_page", {
      parent_page_id: parent.id,
      title: "New",
    })
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("temporarily unavailable")
    expect(failureOf(done)).toContain("Read the object again")
    expect(setup.fake.calls("/v1/pages").filter((call) => call.method === "POST")).toHaveLength(1)
  })

  it("fits long Markdown to the tool limit and returns an offset", async () => {
    const setup = await notionSetup()
    await setup.ready()
    const page = setup.fake.addPage({
      title: "Long",
      parent: { type: "workspace", workspace: true },
      markdown: "x".repeat(110_000),
    })
    const reply = await run(setup, "get_page_markdown", { page_id: page.id })
    expect(reply.data.result).toMatchObject({ total: 110_000 })
    expect(reply.text.length).toBeLessThan(101_000)
    expect(reply.text).toContain("more characters")
    expect(reply.text).toContain("notion_get_page_markdown again with offset")
    const offset = Number((reply.text.match(/offset (\d+)/) ?? [])[1])
    expect(offset).toBeGreaterThan(0)
    await expect(
      run(setup, "get_page_markdown", { page_id: page.id, offset: 110_001 }),
    ).rejects.toThrow("offset must be from 0 to 110000")
  })
})
