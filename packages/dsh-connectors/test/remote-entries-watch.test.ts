import { Context } from "@deepseek-ai/cordis"
import { describe, expect, it } from "vitest"
import { createEntriesHandlers } from "../src/host/remote/entries"
import { HubEntriesRemoteService } from "../src/remote/services"
import type { HubPage } from "../src/shared/hub-views"
import { addCatalogEntry, entrySetup } from "./support/hub"

const owner = { kind: "owner" }

describe("the connector page Remote stream", () => {
  it("skips the page the client already has and sends a changed one", async () => {
    const s = entrySetup()
    const handlers = createEntriesHandlers({
      hub: s.hub,
      insight: s.fixture.runtime.insight,
      choices: s.fixture.runtime.choices,
    })
    const ctx = new Context()
    Object.assign(ctx, { invocation: { peer: { principal: owner } } })
    const service = new HubEntriesRemoteService(ctx, handlers)
    const subject = { kind: "global", targetKind: "bot" } as const
    const controller = new AbortController()
    const firstStream = service
      .watchPage(subject, undefined, controller.signal)
      [Symbol.asyncIterator]()
    const first = (await firstStream.next()).value as HubPage
    expect(first.version).toBeTruthy()

    const resumed = service
      .watchPage(subject, first.version, controller.signal)
      [Symbol.asyncIterator]()
    let settled = false
    const pending = resumed.next().then((result) => {
      settled = true
      return result
    })
    await Promise.resolve()
    expect(settled).toBe(false)

    await addCatalogEntry(s, "wiki")
    const changed = (await pending).value as HubPage
    expect(changed.version).not.toBe(first.version)
    expect(changed.entries).toHaveLength(1)

    controller.abort()
    await firstStream.next()
    await resumed.next()
  })
})
