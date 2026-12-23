import type { Context } from "@deepseek-ai/cordis"
import type { Inquiry, InquiryAnswer } from "@loutres/dsh-connectors/contract"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { createWriteQueue } from "./host/queue"
import { createSenderApi, type SenderApi } from "./host/senders/api"
import {
  type HoldRecord,
  type OutboxRecord,
  SENDERS_DOMAIN,
  type SenderPolicyRecord,
} from "./host/senders/domain"
import { createSenderLibrary, type SenderLibrary } from "./host/senders/library"
import { createLock } from "./host/senders/lock"
import { createSenderStore, type SenderTable } from "./host/senders/store"
import { MAIL_RUNTIME_SERVICE, type MailRuntime } from "./service"

export const name = "connector-mail"

export const inject = ["connectorHub", "storageDomain"]

const MAX_HELD = 50

interface SenderDomain {
  table(name: "policies"): SenderTable<SenderPolicyRecord>
  table(name: "holds"): SenderTable<HoldRecord>
  table(name: "outbox"): SenderTable<OutboxRecord>
  close(): Promise<void>
}

interface HostContext {
  storageDomain: { open(spec: typeof SENDERS_DOMAIN): Promise<SenderDomain> }
  effect(setup: () => unknown, label?: string): unknown
  provide(name: string, value: unknown): void
  logger: { warn(message: string): void }
}

export async function apply(ctx: Context): Promise<void> {
  const host = ctx as unknown as HostContext
  const hub = connectorHubOf(ctx)
  const inquiries = hub.inquiries
  let library: SenderLibrary | undefined
  const requireLibrary = (): SenderLibrary => {
    if (library === undefined) throw new Error("the sender policy service is not ready")
    return library
  }
  const handle = inquiries.registerOwner({
    id: "dsh-connectors-default-senders",
    async answered(inquiry: Inquiry, answer: InquiryAnswer): Promise<void> {
      await requireLibrary().answered(inquiry, answer)
    },
    async expired(inquiry: Inquiry): Promise<void> {
      await requireLibrary().expired(inquiry)
    },
  })
  host.effect(
    () => () => {
      handle.dispose()
    },
    "connector-mail: inquiries",
  )
  const domain = await host.storageDomain.open(SENDERS_DOMAIN)
  host.effect(
    () => async () => {
      await domain.close()
    },
    "connector-mail: storage",
  )
  const store = createSenderStore({
    queue: createWriteQueue(),
    policies: domain.table("policies"),
    holds: domain.table("holds"),
    outbox: domain.table("outbox"),
    now: Date.now,
  })
  const created = createSenderLibrary(
    {
      store,
      lock: createLock(),
      now: Date.now,
      maxHeld: MAX_HELD,
      connectorName: (connectorId) =>
        hub.catalog().find((item) => item.id === connectorId)?.name.en,
    },
    handle,
  )
  library = created
  const api: SenderApi = createSenderApi({
    library: created,
    connections: () => hub.accounts.connections(),
  })
  const runtime: MailRuntime = {
    senders: created,
    api,
    importPolicy: (connectionId, policy) => api.importPolicy(connectionId, policy),
  }
  host.provide(MAIL_RUNTIME_SERVICE, runtime)
  await created.sync(hub.accounts.connections().map((connection) => connection.id))
  host.effect(() => {
    const off = hub.accounts.subscribe(() => {
      const current = library
      if (current === undefined) return
      const ids = hub.accounts.connections().map((connection) => connection.id)
      void current.sync(ids).catch((error: unknown) => {
        host.logger.warn(
          `connector-mail: could not add sender policies for new accounts: ${error instanceof Error ? error.message : String(error)}`,
        )
      })
    })
    return () => {
      off()
    }
  }, "connector-mail: accounts")
}
