import { describe, expect, it } from "vitest"
import {
  type ClientRecord,
  CONNECTOR_ACCOUNTS_DOMAIN,
  type ConnectionRecord,
  clientRecordSchema,
  connectionRecordSchema,
  type RemovalRecord,
  removalRecordSchema,
} from "../src/host/accounts/domain"
import { connectionInfo, createConnectionStore } from "../src/host/accounts/store"
import { createWriteQueue } from "../src/host/queue"
import { memoryFacility } from "./support/storage-facility"

interface AccountsDomain {
  table(name: "connections"): {
    get(key: string): unknown
    entries(): Iterable<[string, unknown]>
    put(key: string, value: unknown): Promise<void>
    delete(key: string): Promise<boolean>
  }
  table(name: "clients"): {
    get(key: string): unknown
    entries(): Iterable<[string, unknown]>
    put(key: string, value: unknown): Promise<void>
    delete(key: string): Promise<boolean>
  }
  table(name: "removals"): {
    get(key: string): unknown
    entries(): Iterable<[string, unknown]>
    put(key: string, value: unknown): Promise<void>
    delete(key: string): Promise<boolean>
  }
  close(): Promise<void>
}

const record = (over: Partial<ConnectionRecord> = {}): ConnectionRecord => ({
  id: "conn-1",
  provider: "acme",
  services: ["inbox"],
  label: "Work",
  account: { subject: "u1", email: "ann@acme.test", name: "Ann" },
  authority: { kind: "oauth", issuer: "https://as.test/token", grantedScopes: ["mail.read"] },
  status: "active",
  createdAt: 10,
  authorizedAt: 10,
  ...over,
})

const removal = (over: Partial<RemovalRecord> = {}): RemovalRecord => ({
  connectionId: "conn-1",
  provider: "proton",
  subject: "u1",
  reference: { bridgeUserId: "b1" },
  label: "Work mail",
  since: 10,
  ...over,
})

const client = (): ClientRecord => ({
  provider: "acme",
  clientId: "id",
  authMethod: "client_secret_post",
  updatedAt: 10,
})

async function openStore() {
  const facility = memoryFacility()
  const domain = await facility.open<AccountsDomain>(CONNECTOR_ACCOUNTS_DOMAIN as never)
  const store = createConnectionStore({
    queue: createWriteQueue(),
    connections: domain.table("connections") as never,
    clients: domain.table("clients") as never,
    pendingRemovals: domain.table("removals") as never,
    now: () => 100,
  })
  return { facility, domain, store }
}

describe("the connector accounts storage domain", () => {
  it("is dsh_connector_accounts version 1 with connections, clients and removals", () => {
    expect(CONNECTOR_ACCOUNTS_DOMAIN.name).toBe("dsh_connector_accounts")
    expect(CONNECTOR_ACCOUNTS_DOMAIN.version).toBe(1)
    expect(Object.keys(CONNECTOR_ACCOUNTS_DOMAIN.tables).sort()).toEqual([
      "clients",
      "connections",
      "removals",
    ])
  })

  it("checks records with zod", () => {
    expect(connectionRecordSchema.safeParse(record()).success).toBe(true)
    expect(connectionRecordSchema.safeParse(record({ id: "" })).success).toBe(false)
    expect(connectionRecordSchema.safeParse(record({ status: "other" as never })).success).toBe(
      false,
    )
    expect(
      connectionRecordSchema.safeParse({
        ...record(),
        authority: { kind: "credential", server: "https://x.test/", parameters: {} },
      }).success,
    ).toBe(false)
    expect(
      connectionRecordSchema.safeParse({
        ...record(),
        authority: { kind: "managed", reference: { ok: true } },
      }).success,
    ).toBe(true)
    expect(
      connectionRecordSchema.safeParse({
        ...record(),
        authority: { kind: "secret" },
      }).success,
    ).toBe(true)
    expect(
      connectionRecordSchema.safeParse({
        ...record(),
        account: { subject: "u1", name: "Ann" },
      }).success,
    ).toBe(true)
    expect(clientRecordSchema.safeParse(client()).success).toBe(true)
    expect(clientRecordSchema.safeParse({ ...client(), authMethod: "other" }).success).toBe(false)
    expect(removalRecordSchema.safeParse(removal()).success).toBe(true)
    expect(removalRecordSchema.safeParse(removal({ connectionId: "" })).success).toBe(false)
  })

  it("rejects an invalid stored record when it opens", async () => {
    const facility = memoryFacility()
    facility.records("dsh_connector_accounts", "connections").broken = { id: "broken" }
    await expect(facility.open(CONNECTOR_ACCOUNTS_DOMAIN as never)).rejects.toThrow()
  })
})

describe("the connection store", () => {
  it("stores, lists, reads and deletes connections", async () => {
    const { domain, store } = await openStore()
    expect(store.list()).toEqual([])
    await store.put(record({ id: "conn-2", createdAt: 20 }))
    await store.put(record({ id: "conn-1", createdAt: 10 }))
    expect(store.list().map((item) => item.id)).toEqual(["conn-1", "conn-2"])
    expect(store.get("conn-1")).toEqual(record({ id: "conn-1", createdAt: 10 }))
    expect(connectionInfo(record({ id: "conn-1", createdAt: 10 }))).toEqual({
      id: "conn-1",
      provider: "acme",
      services: ["inbox"],
      label: "Work",
      account: { subject: "u1", email: "ann@acme.test", name: "Ann" },
      status: "active",
      createdAt: 10,
      authorizedAt: 10,
      method: "oauth",
    })
    await store.remove("conn-1")
    expect(store.get("conn-1")).toBeUndefined()
    expect(store.list().map((item) => item.id)).toEqual(["conn-2"])
    await domain.close()
  })

  it("finds a connection by its account identity, at the provider or the server", async () => {
    const { domain, store } = await openStore()
    await store.put(record())
    await store.put(
      record({
        id: "conn-2",
        authority: { kind: "credential", server: "https://a.test", parameters: {} },
        account: { subject: "u1" },
      }),
    )
    expect(store.byAccount({ at: "provider", provider: "acme", subject: "u1" })?.id).toBe("conn-1")
    expect(store.byAccount({ at: "provider", provider: "acme", subject: "u2" })).toBeUndefined()
    expect(
      store.byAccount({
        at: "server",
        provider: "acme",
        server: "https://a.test",
        subject: "u1",
      })?.id,
    ).toBe("conn-2")
    expect(
      store.byAccount({
        at: "server",
        provider: "acme",
        server: "https://b.test",
        subject: "u1",
      }),
    ).toBeUndefined()
    await domain.close()
  })

  it("sets a status with its reason, unless the connection was signed in again meanwhile", async () => {
    const { domain, store } = await openStore()
    await store.put(record({ authorizedAt: 5 }))
    await store.setStatus("conn-1", "needs-reauth", { en: "expired" }, { authorizedAt: 5 })
    expect(store.get("conn-1")).toMatchObject({
      status: "needs-reauth",
      statusReason: { en: "expired" },
    })
    await store.setStatus("conn-1", "error", { en: "stale" }, { authorizedAt: 4 })
    expect(store.get("conn-1")).toMatchObject({
      status: "needs-reauth",
      statusReason: { en: "expired" },
    })
    await store.setStatus("conn-1", "active")
    expect(store.get("conn-1")?.statusReason).toBeUndefined()
    await store.setStatus("missing", "active")
    expect(store.get("missing")).toBeUndefined()
    await domain.close()
  })

  it("renames a connection and refuses an unknown one", async () => {
    const { domain, store } = await openStore()
    await store.put(record())
    expect((await store.rename("conn-1", "Home")).label).toBe("Home")
    expect(store.get("conn-1")?.label).toBe("Home")
    await expect(store.rename("missing", "Home")).rejects.toThrow("no connection")
    await domain.close()
  })

  it("stores, replaces and deletes OAuth clients", async () => {
    const { domain, store } = await openStore()
    expect(store.client("acme")).toBeUndefined()
    await store.setClient("acme", { clientId: "id", authMethod: "client_secret_post" })
    expect(store.client("acme")).toEqual({
      provider: "acme",
      clientId: "id",
      authMethod: "client_secret_post",
      updatedAt: 100,
    })
    await store.setClient("acme", { clientId: "other" })
    expect(store.client("acme")).toEqual({
      provider: "acme",
      clientId: "other",
      updatedAt: 100,
    })
    await store.setClient("acme", undefined)
    expect(store.client("acme")).toBeUndefined()
    await domain.close()
  })

  it("stores and drops pending removals, oldest first", async () => {
    const { domain, store } = await openStore()
    await store.putRemoval(removal({ connectionId: "conn-2", since: 20 }))
    await store.putRemoval(removal({ connectionId: "conn-1", since: 10 }))
    expect(store.removals().map((item) => item.connectionId)).toEqual(["conn-1", "conn-2"])
    await store.dropRemoval("conn-1")
    expect(store.removals().map((item) => item.connectionId)).toEqual(["conn-2"])
    await domain.close()
  })

  it("notifies its subscribers on changes", async () => {
    const { domain, store } = await openStore()
    let calls = 0
    const off = store.subscribe(() => {
      calls++
    })
    await store.put(record())
    await store.setStatus("conn-1", "active")
    await store.put(record({ id: "conn-2" }))
    expect(calls).toBe(3)
    off()
    await store.put(record({ id: "conn-3" }))
    expect(calls).toBe(3)
    await domain.close()
  })

  it("keeps its records when the domain is closed and opened again", async () => {
    const facility = memoryFacility()
    const first = await facility.open<AccountsDomain>(CONNECTOR_ACCOUNTS_DOMAIN as never)
    const firstStore = createConnectionStore({
      queue: createWriteQueue(),
      connections: first.table("connections") as never,
      clients: first.table("clients") as never,
      pendingRemovals: first.table("removals") as never,
      now: () => 100,
    })
    const stored = record()
    await firstStore.put(stored)
    await firstStore.setClient("acme", { clientId: "id" })
    await firstStore.putRemoval(removal())
    await first.close()
    const second = await facility.open<AccountsDomain>(CONNECTOR_ACCOUNTS_DOMAIN as never)
    const secondStore = createConnectionStore({
      queue: createWriteQueue(),
      connections: second.table("connections") as never,
      clients: second.table("clients") as never,
      pendingRemovals: second.table("removals") as never,
      now: () => 100,
    })
    expect(secondStore.get("conn-1")).toEqual(stored)
    expect(secondStore.client("acme")?.clientId).toBe("id")
    expect(secondStore.removals()[0]?.connectionId).toBe("conn-1")
    await second.close()
  })
})
