import type { Context } from "@deepseek-ai/cordis"
import { describe, expect, it } from "vitest"
import { CONTRACT_VERSION, type ConnectorHub, HUB_SERVICE } from "../src/contract"
import type { CONNECTORS_DOMAIN } from "../src/host/domain"
import { apply, inject, name } from "../src/index"
import { connector, emptyValues } from "./support/hub"
import { memoryFacility } from "./support/storage-facility"

describe("the connector-hub row", () => {
  it("opens the storage domain, provides the hub and registers the catalog source", async () => {
    expect(name).toBe("connector-hub")
    expect(inject).toEqual(["storageDomain"])
    const facility = memoryFacility()
    const services = new Map<string, unknown>()
    const disposers: (() => unknown)[] = []
    const ctx = {
      storageDomain: {
        open: (spec: typeof CONNECTORS_DOMAIN) => facility.open(spec),
      },
      effect(setup: () => unknown) {
        const disposer = setup()
        if (typeof disposer === "function") disposers.push(disposer as () => unknown)
        return disposer
      },
      provide(serviceName: string, value: unknown) {
        services.set(serviceName, value)
      },
    } as unknown as Context
    await apply(ctx)
    const hub = services.get(HUB_SERVICE) as ConnectorHub | undefined
    expect(hub).toBeDefined()
    if (hub === undefined) return
    expect(hub.contract).toBe(CONTRACT_VERSION)
    expect(hub.sources().map((source) => source.id)).toEqual(["catalog"])
    hub.registerConnector(connector("wiki"))
    const added = await hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    expect(added.ok).toBe(true)
    expect(hub.entries.list()).toHaveLength(1)
    for (const dispose of [...disposers].reverse()) await dispose()
  })
})
