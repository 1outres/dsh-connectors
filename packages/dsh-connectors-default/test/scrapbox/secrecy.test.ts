import { describe, expect, it } from "vitest"
import { ANN_PAT, createFakeCosense } from "./support/fake-cosense"
import { approve, ask, providerSetup, run, scrapboxSetup } from "./support/setup"

describe("the Cosense Personal Access Token", () => {
  it("never appears in a result, an action, a log or an account view", async () => {
    const setup = await scrapboxSetup()
    const view = await setup.ready()
    setup.fake.addPage("help-jp", "Page", ["one"])
    const replies = await Promise.all([
      run(setup, "search", { project: "help-jp", query: "one" }),
      run(setup, "read_page", { project: "help-jp", title: "Page" }),
      run(setup, "list_pages", { project: "help-jp" }),
      run(setup, "related_pages", { project: "help-jp", title: "Page" }),
    ])
    const action = await ask(setup, "append_lines", {
      project: "help-jp",
      title: "Page",
      text: "two",
    })
    const done = await approve(setup, action.id)
    const shown = JSON.stringify({
      replies,
      view,
      connections: setup.connectionStore.list(),
      panel: setup.panel.snapshot(),
      log: setup.log,
      action,
      done,
    })
    expect(shown).not.toContain(ANN_PAT)
    expect(
      setup.fake.seen.some((request) => request.headers["x-personal-access-token"] === ANN_PAT),
    ).toBe(true)
  })

  it("is not sent to another origin when Cosense redirects there", async () => {
    const setup = await providerSetup()
    const other = createFakeCosense()
    await other.listen()
    try {
      setup.fake.fail("/api/users/me", {
        status: 302,
        headers: { location: `${other.url}/api/users/me` },
      })
      expect(await setup.attempt()).toMatchObject({
        connected: false,
        reason: {
          en: "This URL redirects somewhere else. Enter the Cosense URL.",
          ja: "このURLは別の場所に転送されます。Cosense の URL を入れてください。",
        },
      })
      expect(other.seen).toEqual([])
    } finally {
      await other.close()
    }
  })
})
