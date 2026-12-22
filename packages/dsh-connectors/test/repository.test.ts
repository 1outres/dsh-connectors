import { describe, expect, it } from "vitest"
import type { ConnectorEntry, TargetOverride, TargetRef } from "../src/contract"
import {
  CONNECTORS_DOMAIN,
  type EntryOverrideRecord,
  type EntryStateRecord,
  entryOverrideRecordSchema,
  entryRecordSchema,
  entryStateRecordSchema,
} from "../src/host/domain"
import { type ConnectorTable, createConnectorRepository } from "../src/host/repository"
import { memoryFacility } from "./support/storage-facility"

interface ConnectorsDomain {
  table(name: "entries"): ConnectorTable<ConnectorEntry>
  table(name: "entry_states"): ConnectorTable<EntryStateRecord>
  table(name: "overrides"): ConnectorTable<EntryOverrideRecord>
  close(): Promise<void>
}

const bot: TargetRef = { kind: "bot", id: "b1" }
const workspace: TargetRef = { kind: "workspace", id: "w1" }

const entry = (id: string): ConnectorEntry => ({
  id,
  source: { id: "catalog", input: { connector: id } },
  scope: { kind: "global" },
  base: {
    accounts: ["work"],
    settings: { mode: "fast" },
    permissions: { search: "ask" },
  },
  initially: { bot: true },
  createdAt: 10,
})

const openRepository = async () => {
  const facility = memoryFacility()
  const domain = await facility.open<ConnectorsDomain>(CONNECTORS_DOMAIN)
  const repository = createConnectorRepository({
    entries: domain.table("entries"),
    states: domain.table("entry_states"),
    overrides: domain.table("overrides"),
  })
  return { facility, domain, repository }
}

describe("the connectors storage domain", () => {
  it("is dsh_connectors version 1 with entries, entry states and overrides tables", () => {
    expect(CONNECTORS_DOMAIN.name).toBe("dsh_connectors")
    expect(CONNECTORS_DOMAIN.version).toBe(1)
    expect(Object.keys(CONNECTORS_DOMAIN.tables).sort()).toEqual([
      "entries",
      "entry_states",
      "overrides",
    ])
  })

  it("checks records with zod", () => {
    expect(entryRecordSchema.safeParse(entry("e1")).success).toBe(true)
    expect(entryRecordSchema.safeParse({ ...entry("e1"), id: "" }).success).toBe(false)
    expect(
      entryRecordSchema.safeParse({
        ...entry("e1"),
        base: { accounts: "a", settings: {}, permissions: {} },
      }).success,
    ).toBe(false)
    expect(entryStateRecordSchema.safeParse({ entryId: "e1", state: null }).success).toBe(true)
    expect(entryStateRecordSchema.safeParse({ entryId: "", state: null }).success).toBe(false)
    expect(
      entryOverrideRecordSchema.safeParse({
        target: bot,
        entryId: "e1",
        override: { enabled: "yes" },
      }).success,
    ).toBe(false)
    expect(
      entryOverrideRecordSchema.safeParse({
        target: bot,
        entryId: "e1",
        override: { permissions: { search: { permission: "sometimes" } } },
      }).success,
    ).toBe(false)
  })

  it("rejects an invalid stored record when it opens", async () => {
    const facility = memoryFacility()
    facility.records("dsh_connectors", "entries").broken = { id: "broken" }
    await expect(facility.open<ConnectorsDomain>(CONNECTORS_DOMAIN)).rejects.toThrow()
  })
})

describe("the connector repository", () => {
  it("stores, reads and deletes entries", async () => {
    const { repository, domain } = await openRepository()
    const first = entry("e1")
    const second = { ...entry("e2"), scope: { kind: "target" as const, target: bot } }
    await repository.putEntry(first)
    await repository.putEntry(second)
    expect(repository.entry("e1")).toEqual(first)
    expect(repository.entries()).toEqual([first, second])
    await repository.putEntry({ ...first, createdAt: 20 })
    expect(repository.entry("e1")?.createdAt).toBe(20)
    await repository.deleteEntry("e1")
    expect(repository.entry("e1")).toBeUndefined()
    expect(repository.entries()).toEqual([second])
    await domain.close()
  })

  it("stores, replaces and deletes entry states", async () => {
    const { repository, domain } = await openRepository()
    expect(repository.state("e1")).toBeUndefined()
    await repository.putState("e1", null)
    expect(repository.state("e1")).toBeNull()
    await repository.putState("e1", { cursor: 2, items: ["a"] })
    expect(repository.state("e1")).toEqual({ cursor: 2, items: ["a"] })
    await repository.deleteState("e1")
    expect(repository.state("e1")).toBeUndefined()
    await domain.close()
  })

  it("stores overrides per target and entry and removes them by entry or target", async () => {
    const { repository, domain } = await openRepository()
    const first: TargetOverride = {
      enabled: true,
      accounts: ["work"],
      settings: { mode: "fast" },
      permissions: { search: { permission: "ask", accounts: { work: "allow" } } },
    }
    const second: TargetOverride = { enabled: false }
    await repository.putOverride(bot, "e1", first)
    await repository.putOverride(bot, "e2", second)
    await repository.putOverride(workspace, "e1", second)
    expect(repository.override(bot, "e1")).toEqual(first)
    expect(repository.override(bot, "e2")).toEqual(second)
    expect(repository.override(workspace, "e1")).toEqual(second)
    await repository.putOverride(bot, "e1", { enabled: false })
    expect(repository.override(bot, "e1")).toEqual({ enabled: false })
    await repository.deleteOverride(bot, "e1")
    expect(repository.override(bot, "e1")).toBeUndefined()
    await repository.deleteOverridesOfEntry("e1")
    expect(repository.override(workspace, "e1")).toBeUndefined()
    expect(repository.override(bot, "e2")).toEqual(second)
    await repository.deleteOverridesOfTarget(bot)
    expect(repository.override(bot, "e2")).toBeUndefined()
    await domain.close()
  })

  it("keeps its records after the domain is closed and opened again", async () => {
    const facility = memoryFacility()
    const first = await facility.open<ConnectorsDomain>(CONNECTORS_DOMAIN)
    const repository = createConnectorRepository({
      entries: first.table("entries"),
      states: first.table("entry_states"),
      overrides: first.table("overrides"),
    })
    const stored = entry("e1")
    await repository.putEntry(stored)
    await repository.putState("e1", { cursor: 3 })
    await repository.putOverride(bot, "e1", { enabled: true })
    await first.close()
    const second = await facility.open<ConnectorsDomain>(CONNECTORS_DOMAIN)
    const reopened = createConnectorRepository({
      entries: second.table("entries"),
      states: second.table("entry_states"),
      overrides: second.table("overrides"),
    })
    expect(reopened.entry("e1")).toEqual(stored)
    expect(reopened.state("e1")).toEqual({ cursor: 3 })
    expect(reopened.override(bot, "e1")).toEqual({ enabled: true })
    await second.close()
  })
})
