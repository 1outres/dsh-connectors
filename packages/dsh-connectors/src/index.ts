import { randomUUID } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import z from "@deepseek-ai/schemastery"
import { type ConnectorEntry, HUB_SERVICE } from "./contract"
import { catalogSource } from "./host/catalog-source"
import { CONNECTORS_DOMAIN, type EntryOverrideRecord, type EntryStateRecord } from "./host/domain"
import { createConnectorHub } from "./host/hub"
import { type ConnectorTable, createConnectorRepository } from "./host/repository"

export const name = "connector-hub"

export const inject = ["storageDomain"]

export const Config = z.object({})

interface ConnectorsDomain {
  table(name: "entries"): ConnectorTable<ConnectorEntry>
  table(name: "entry_states"): ConnectorTable<EntryStateRecord>
  table(name: "overrides"): ConnectorTable<EntryOverrideRecord>
  close(): Promise<void>
}

interface HostServices {
  storageDomain: {
    open(spec: typeof CONNECTORS_DOMAIN): Promise<ConnectorsDomain>
  }
}

export async function apply(ctx: Context): Promise<void> {
  const services = ctx as unknown as HostServices
  const domain = await services.storageDomain.open(CONNECTORS_DOMAIN)
  const repository = createConnectorRepository({
    entries: domain.table("entries"),
    states: domain.table("entry_states"),
    overrides: domain.table("overrides"),
  })
  const runtime = createConnectorHub({
    repository,
    newId: () => randomUUID(),
    now: Date.now,
  })
  ctx.effect(
    () => async () => {
      await runtime.dispose()
      await domain.close()
    },
    "connector-hub: storage and state",
  )
  const source = runtime.hub.registerSource(catalogSource)
  ctx.effect(() => () => source.dispose(), "connector-hub: catalog source")
  ctx.provide(HUB_SERVICE, runtime.hub)
}
