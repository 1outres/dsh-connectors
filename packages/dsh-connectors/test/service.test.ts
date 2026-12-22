import type { Context } from "@deepseek-ai/cordis"
import { describe, expect, it } from "vitest"
import { HUB_SERVICE } from "../src/contract"
import { connectorHubOf } from "../src/modules/service"
import { hubFixture } from "./support/hub"

describe("connectorHubOf", () => {
  it("reads the connectorHub service from the context", () => {
    const fixture = hubFixture()
    const ctx = {
      get: (name: string) => (name === HUB_SERVICE ? fixture.hub : undefined),
    } as unknown as Context
    expect(connectorHubOf(ctx)).toBe(fixture.hub)
  })

  it("refuses when the connectorHub service is not available", () => {
    const ctx = { get: () => undefined } as unknown as Context
    expect(() => connectorHubOf(ctx)).toThrow(HUB_SERVICE)
  })
})
