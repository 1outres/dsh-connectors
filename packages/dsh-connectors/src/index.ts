import { createHash, randomBytes, randomUUID } from "node:crypto"
import type { Context } from "@deepseek-ai/cordis"
import z from "@deepseek-ai/schemastery"
import { CONNECTION_CALLBACK_PATH, type ConnectorEntry, HUB_SERVICE } from "./contract"
import { createConnectionAccounts } from "./host/accounts/accounts"
import type { CredentialFetch } from "./host/accounts/credential-http"
import {
  type ClientRecord,
  CONNECTOR_ACCOUNTS_DOMAIN,
  type ConnectionRecord,
  type RemovalRecord,
} from "./host/accounts/domain"
import type { OAuthFetch } from "./host/accounts/oauth"
import type { CredentialRecords } from "./host/accounts/secret-record"
import { catalogSource } from "./host/catalog-source"
import { CONNECTORS_DOMAIN, type EntryOverrideRecord, type EntryStateRecord } from "./host/domain"
import { createConnectorHub } from "./host/hub"
import { createWriteQueue } from "./host/queue"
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

interface AccountsDomain {
  table(name: "connections"): ConnectorTable<ConnectionRecord>
  table(name: "clients"): ConnectorTable<ClientRecord>
  table(name: "removals"): ConnectorTable<RemovalRecord>
  close(): Promise<void>
}

interface CredentialService {
  readRecord(
    key: string,
  ): Promise<{ readonly kind: string; readonly payload?: unknown } | undefined>
  modifyRecord(
    key: string,
    mutate: () => Promise<{ kind: "grant"; payload: object } | undefined>,
  ): Promise<unknown>
  deleteRecord(key: string): Promise<unknown>
}

interface WebServerServices {
  webServer: {
    register(route: {
      readonly kind: "exact"
      readonly path: string
      resource(request: Request): Promise<Response>
    }): () => void
  }
}

interface HostServices {
  storageDomain: {
    open(spec: typeof CONNECTORS_DOMAIN): Promise<ConnectorsDomain>
    open(spec: typeof CONNECTOR_ACCOUNTS_DOMAIN): Promise<AccountsDomain>
  }
}

export async function apply(ctx: Context): Promise<void> {
  const services = ctx as unknown as HostServices
  const warn = (message: string) => ctx.logger.warn(message)

  const timers = new Set<ReturnType<typeof setTimeout>>()
  const later = (ms: number, work: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      work()
    }, ms)
    timers.add(timer)
    return () => {
      clearTimeout(timer)
      timers.delete(timer)
    }
  }
  ctx.effect(
    () => () => {
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
    },
    "connector-hub: timers",
  )

  let credentialService: CredentialService | undefined
  const credentials = (): CredentialService => {
    if (credentialService === undefined) {
      throw new Error("DSH's credential store is not available, so no account can be used")
    }
    return credentialService
  }
  const credentialRecords: CredentialRecords = {
    readRecord: (key) => credentials().readRecord(key),
    modifyRecord: (key, mutate) => credentials().modifyRecord(key, mutate),
    deleteRecord: (key) => credentials().deleteRecord(key),
  }
  ctx.inject(["credentials"], (credentialsCtx) => {
    const records = (credentialsCtx as unknown as { credentials: CredentialService }).credentials
    credentialsCtx.effect(() => {
      credentialService = records
      return () => {
        credentialService = undefined
      }
    }, "connector-hub: account credentials")
  })

  const domain = await services.storageDomain.open(CONNECTORS_DOMAIN)
  const accountsDomain = await services.storageDomain.open(CONNECTOR_ACCOUNTS_DOMAIN)
  const repository = createConnectorRepository({
    entries: domain.table("entries"),
    states: domain.table("entry_states"),
    overrides: domain.table("overrides"),
  })
  const oauthFetch: OAuthFetch = (url, init) => fetch(url, init)
  const credentialFetch: CredentialFetch = (url, init) => fetch(url, init)
  const accountsQueue = createWriteQueue()
  const runtime = createConnectorHub({
    repository,
    newId: () => randomUUID(),
    now: Date.now,
    connections: (connectors) =>
      createConnectionAccounts({
        queue: accountsQueue,
        connections: accountsDomain.table("connections"),
        clients: accountsDomain.table("clients"),
        removals: accountsDomain.table("removals"),
        connectors,
        credentials: credentialRecords,
        credentialsReady: () => credentialService !== undefined,
        oauthFetch,
        credentialFetch,
        now: Date.now,
        newConnectionId: () => `conn-${randomBytes(6).toString("hex")}`,
        newAttemptId: () => `att-${randomBytes(6).toString("hex")}`,
        secret: () => randomBytes(32).toString("base64url"),
        challenge: (verifier) => createHash("sha256").update(verifier).digest("base64url"),
        later,
        deadline: (ms) => AbortSignal.timeout(ms),
        warn,
      }),
  })
  ctx.inject(["credentials"], (credentialsCtx) => {
    const records = (credentialsCtx as unknown as { credentials: CredentialService }).credentials
    credentialsCtx.effect(() => {
      credentialService = records
      runtime.connections.reloadClients()
      return () => {
        credentialService = undefined
      }
    }, "connector-hub: account credentials")
  })
  ctx.effect(
    () => async () => {
      await runtime.dispose()
      await domain.close()
      await accountsDomain.close()
    },
    "connector-hub: storage and state",
  )
  const source = runtime.hub.registerSource(catalogSource)
  ctx.effect(() => () => source.dispose(), "connector-hub: catalog source")
  ctx.inject(["webServer"], (webCtx) => {
    const { webServer } = webCtx as unknown as WebServerServices
    webCtx.effect(
      () =>
        webServer.register({
          kind: "exact",
          path: CONNECTION_CALLBACK_PATH,
          resource: (request) => runtime.connections.callback(request),
        }),
      "connector-hub: OAuth callback route",
    )
  })
  ctx.provide(HUB_SERVICE, runtime.hub)
}
