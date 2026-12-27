import type { CredentialHttp } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { createScrapboxApi } from "../../src/scrapbox/host/scrapbox/api"
import { settle } from "../support/harness"
import { outputOf, run, scrapboxSetup, signal } from "./support/setup"

const previewPath = "/api/pages/v2/help-jp/page-edit-for-ai/preview"

describe("Cosense's errors", () => {
  it("marks the account for a new token on 401 and says so", async () => {
    const setup = await scrapboxSetup()
    const view = await setup.ready()
    setup.fake.fail("/api/pages/help-jp", {
      status: 401,
      body: JSON.stringify({ error: "NotLoggedInError", message: "Not logged in" }),
    })
    await expect(run(setup, "list_pages", { project: "help-jp" })).rejects.toThrow(
      "Cosense did not accept the token. Connect the account again with a new Personal Access Token.",
    )
    await settle()
    expect(setup.connectionStore.get(view.id)?.status).toBe("needs-reauth")
  })

  it("keeps the account on 403 and says the project is not available", async () => {
    const setup = await scrapboxSetup()
    const view = await setup.ready()
    setup.fake.fail("/api/pages/help-jp", {
      status: 403,
      body: JSON.stringify({ name: "NotMemberError", message: "Not a member" }),
    })
    await expect(run(setup, "list_pages", { project: "help-jp" })).rejects.toThrow(
      "This Cosense account cannot use this project.",
    )
    expect(setup.connectionStore.get(view.id)?.status).toBe("active")
  })

  it("says when a page or project is missing", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.fail("/api/pages/help-jp", {
      status: 404,
      body: JSON.stringify({ name: "NotFoundError", message: "Project not found" }),
    })
    await expect(run(setup, "list_pages", { project: "help-jp" })).rejects.toThrow(
      "Cosense could not find that page or project.",
    )
  })

  it("says when someone else changed the page", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Page", ["one"])
    setup.fake.fail(previewPath, {
      status: 409,
      body: JSON.stringify({ error: "NotFastForward", message: "Page changed" }),
    })
    await expect(
      run(setup, "append_lines", { project: "help-jp", title: "Page", text: "two" }),
    ).rejects.toThrow("The page changed since it was read. Read it again.")
  })

  it("says when the title already exists", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.fail(previewPath, {
      status: 409,
      body: JSON.stringify({ error: "DuplicateTitle", message: "Page title exists" }),
    })
    await expect(
      run(setup, "create_page", { project: "help-jp", title: "New page" }),
    ).rejects.toThrow("A page with this title already exists.")
  })

  it("says when Cosense cannot apply the changes", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Page", ["one"])
    setup.fake.fail(previewPath, {
      status: 422,
      body: JSON.stringify({ message: "invalid changes" }),
    })
    await expect(
      run(setup, "append_lines", { project: "help-jp", title: "Page", text: "two" }),
    ).rejects.toThrow(
      "Cosense could not apply this change. A line may be gone; read the page again.",
    )
  })

  it("says when the change is too large for the edit API", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.addPage("help-jp", "Page", ["one"])
    setup.fake.fail(previewPath, { status: 400, body: "request entity too large" })
    await expect(
      run(setup, "append_lines", { project: "help-jp", title: "Page", text: "two" }),
    ).rejects.toThrow("This change is too large for the Cosense AI edit API (100 KiB limit).")
  })

  it("says when the request itself is too large before sending it", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    await expect(
      run(setup, "create_page", {
        project: "help-jp",
        title: "Huge",
        body: "x".repeat(110_000),
      }),
    ).rejects.toThrow(/The change is \d+ bytes. Cosense takes at most 102400 bytes./)
    expect(setup.fake.calls(previewPath)).toEqual([])
  })

  it("gives the seconds to wait on 429 and 503 without waiting", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.fail("/api/pages/help-jp", {
      status: 429,
      body: "busy",
      headers: { "retry-after": "17" },
    })
    await expect(run(setup, "list_pages", { project: "help-jp" })).rejects.toThrow(
      "Cosense is busy. Try again in 17 seconds.",
    )
    setup.fake.fail("/api/pages/help-jp", {
      status: 503,
      body: "busy",
      headers: { "retry-after": "3" },
    })
    await expect(run(setup, "list_pages", { project: "help-jp" })).rejects.toThrow(
      "Cosense returned an error (HTTP 503): busy. Try again in 3 seconds.",
    )
  })

  it("follows a redirect inside the same server", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.fail("/api/pages/help-jp", {
      status: 302,
      headers: { location: "/api/pages/help-jp" },
    })
    const output = outputOf(await run(setup, "list_pages", { project: "help-jp" }))
    expect(output.data).toMatchObject({ count: 0 })
    expect(setup.fake.calls("/api/pages/help-jp")).toHaveLength(2)
  })

  it("does not follow a redirect to another origin", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.fail("/api/pages/help-jp", {
      status: 302,
      headers: { location: "https://elsewhere.example.com/api/pages/help-jp" },
    })
    await expect(run(setup, "list_pages", { project: "help-jp" })).rejects.toThrow(
      "Cosense redirected the request to another address.",
    )
    expect(setup.fake.calls("/api/pages/help-jp")).toHaveLength(1)
  })

  it("says when an answer is not JSON", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.fail("/api/pages/help-jp", {
      status: 200,
      body: "<html>oops</html>",
      contentType: "text/html",
    })
    await expect(run(setup, "list_pages", { project: "help-jp" })).rejects.toThrow(
      "Cosense answered HTTP 200 with something this connector cannot read.",
    )
  })

  it("names the field of an answer whose shape is wrong, without the answer itself", async () => {
    const setup = await scrapboxSetup()
    await setup.ready()
    setup.fake.fail("/api/pages/help-jp", {
      status: 200,
      body: JSON.stringify({ pages: "no" }),
    })
    await expect(run(setup, "list_pages", { project: "help-jp" })).rejects.toThrow(
      /did not have the expected shape: page list:/,
    )
  })

  it("refuses an answer that bot-core cut at 32 MiB", async () => {
    const http: CredentialHttp = {
      request: async () => ({
        status: 200,
        headers: {},
        body: new Uint8Array(),
        truncated: true,
      }),
    }
    const api = createScrapboxApi(http, "https://scrapbox.io")
    await expect(
      api.call({ method: "GET", path: "/api/projects", signal: signal() }),
    ).rejects.toThrow("Cosense's answer was larger than 32 MiB.")
  })

  it("wraps a network failure", async () => {
    const http: CredentialHttp = {
      request: async () => {
        throw new Error("boom")
      },
    }
    const api = createScrapboxApi(http, "https://scrapbox.io")
    await expect(
      api.call({ method: "GET", path: "/api/projects", signal: signal() }),
    ).rejects.toThrow("Could not reach Cosense: boom")
  })
})
