import { Context } from "@deepseek-ai/cordis"
import { describe, expect, it } from "vitest"
import { createApprovalAsks } from "../src/host/approval-asks"
import { createAsksHandlers } from "../src/host/remote/asks"
import { createEntriesHandlers } from "../src/host/remote/entries"
import { HubAsksRemoteService, HubEntriesRemoteService } from "../src/remote/services"
import { entrySetup } from "./support/hub"

describe("the Remote services on a Cordis context", () => {
  it("provide their namespaces and refuse a call that is not the owner's", async () => {
    const ctx = new Context()
    const s = entrySetup()
    const entries = new HubEntriesRemoteService(
      ctx,
      createEntriesHandlers({
        hub: s.hub,
        insight: s.fixture.runtime.insight,
        choices: s.fixture.runtime.choices,
      }),
    )
    new HubAsksRemoteService(ctx, createAsksHandlers(createApprovalAsks({ newId: () => "a" })))
    expect(ctx.get("connectorHubEntries")).toBeDefined()
    expect(ctx.get("connectorHubAsks")).toBeDefined()
    await expect(entries.removeEntry("e1")).rejects.toThrow(/only the owner/)
    const stream = entries.watchOverview()[Symbol.asyncIterator]()
    await expect(stream.next()).rejects.toThrow(/only the owner/)
  })
})
