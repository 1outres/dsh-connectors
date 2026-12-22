import type { Context } from "@deepseek-ai/cordis"
import { describe, expect, it } from "vitest"
import {
  CONNECTION_CALLBACK_PATH,
  CONTRACT_VERSION,
  type ConnectorHub,
  HUB_SERVICE,
} from "../src/contract"
import type { CONNECTORS_DOMAIN } from "../src/host/domain"
import { apply, inject, name } from "../src/index"
import { fakeSecretProvider, memoryCredentials } from "./support/accounts"
import { connector, emptyValues } from "./support/hub"
import { memoryFacility } from "./support/storage-facility"

describe("the connector-hub row", () => {
  it("opens its storage domains, provides the hub and registers the catalog source", async () => {
    expect(name).toBe("connector-hub")
    expect(inject).toEqual(["storageDomain"])
    const facility = memoryFacility()
    const services = new Map<string, unknown>()
    const disposers: (() => unknown)[] = []
    const routes: { path: string; resource(request: Request): Promise<Response> }[] = []
    const credentials = memoryCredentials()
    const child = (extra: Record<string, unknown>) => ({
      ...extra,
      effect(setup: () => unknown) {
        const disposer = setup()
        if (typeof disposer === "function") disposers.push(disposer as () => unknown)
        return disposer
      },
    })
    const ctx = {
      storageDomain: {
        open: (spec: typeof CONNECTORS_DOMAIN) => facility.open(spec),
      },
      logger: { warn: () => {} },
      effect(setup: () => unknown) {
        const disposer = setup()
        if (typeof disposer === "function") disposers.push(disposer as () => unknown)
        return disposer
      },
      on() {
        return () => {}
      },
      provide(serviceName: string, value: unknown) {
        services.set(serviceName, value)
      },
      inject(names: readonly string[], callback: (scope: unknown) => void) {
        if (names.includes("credentials")) callback(child({ credentials }))
        if (names.includes("webServer")) {
          callback(
            child({
              webServer: {
                register(route: {
                  readonly path: string
                  resource(request: Request): Promise<Response>
                }) {
                  routes.push(route)
                  return () => {
                    const index = routes.indexOf(route)
                    if (index >= 0) routes.splice(index, 1)
                  }
                },
              },
            }),
          )
        }
      },
    } as unknown as Context
    await apply(ctx)
    const hub = services.get(HUB_SERVICE) as ConnectorHub | undefined
    expect(hub).toBeDefined()
    if (hub === undefined) return
    expect(hub.contract).toBe(CONTRACT_VERSION)
    expect(hub.sources().map((source) => source.id)).toEqual(["catalog", "mcp"])
    expect(hub.events.streams({ kind: "bot", id: "b1" })).toEqual([])
    expect(hub.inquiries.open()).toEqual([])
    hub.registerConnector(connector("wiki"))
    const added = await hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
    })
    expect(added.ok).toBe(true)
    expect(hub.entries.list()).toHaveLength(1)

    expect(routes.map((route) => route.path)).toEqual([CONNECTION_CALLBACK_PATH])
    const route = routes[0]
    if (route === undefined) throw new Error("the callback route is not registered")
    expect(
      (await route.resource(new Request("https://dsh.example/oauth?state=missing&code=x"))).status,
    ).toBe(400)
    expect(
      (await route.resource(new Request("https://dsh.example/oauth", { method: "POST" }))).status,
    ).toBe(204)

    const disposeProvider = hub.registerProvider(fakeSecretProvider({ services: ["notes"] }))
    expect(hub.accounts.providers().map((provider) => provider.id)).toEqual(["mcp-demo"])
    expect(() => hub.registerProvider(fakeSecretProvider({ services: ["notes"] }))).toThrow(
      "already registered",
    )
    const result = await hub.accounts.connectCredential({
      provider: "mcp-demo",
      services: ["notes"],
      values: { TOKEN: "abc", TEAM: "one" },
      label: "work",
    })
    if (!result.connected) throw new Error(result.reason.en)
    expect(result.view).toMatchObject({
      method: "secret",
      provider: "mcp-demo",
      label: "work",
      services: ["notes"],
    })
    expect(hub.accounts.connections()).toHaveLength(1)
    expect(hub.accounts.snapshot().providers[0]?.services).toEqual([
      { connectorId: "notes", name: "notes", scopes: [] },
    ])
    expect(credentials.records.get(`connector-hub/secret-${result.view.id}`)).toMatchObject({
      payload: { secrets: { TOKEN: "abc", TEAM: "one" } },
    })
    expect(JSON.stringify(facility.records("dsh_connector_accounts", "connections"))).not.toContain(
      "abc",
    )
    expect(Object.keys(facility.records("dsh_connector_accounts", "connections"))).toHaveLength(1)
    disposeProvider()
    expect(hub.accounts.providers()).toEqual([])
    for (const dispose of [...disposers].reverse()) await dispose()
    expect(routes).toEqual([])
  })
})
