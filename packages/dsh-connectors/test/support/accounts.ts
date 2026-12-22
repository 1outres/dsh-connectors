import type {
  AnyConnectorDefinition,
  ConnectionProvider,
  CredentialConnectionProvider,
  CredentialHttp,
  ManagedConnectionProvider,
  OAuthConnectionProvider,
  SecretConnectionProvider,
} from "../../src/contract"
import { createConnectionAccounts } from "../../src/host/accounts/accounts"
import type { CredentialFetch } from "../../src/host/accounts/credential-http"
import {
  type ClientRecord,
  CONNECTOR_ACCOUNTS_DOMAIN,
  type ConnectionRecord,
  type RemovalRecord,
} from "../../src/host/accounts/domain"
import type { OAuthFetch } from "../../src/host/accounts/oauth"
import type { CredentialRecords } from "../../src/host/accounts/secret-record"
import { type ConnectionStore, createConnectionStore } from "../../src/host/accounts/store"
import { createWriteQueue } from "../../src/host/queue"
import type { ConnectorTable } from "../../src/host/repository"
import { memoryFacility } from "./storage-facility"

export interface AccountsStoreFixture {
  readonly store: ConnectionStore
  readonly connections: ConnectorTable<ConnectionRecord>
  readonly clients: ConnectorTable<ClientRecord>
  readonly removals: ConnectorTable<RemovalRecord>
  readonly facility: ReturnType<typeof memoryFacility>
  close(): Promise<void>
}

export async function accountsStoreFixture(
  now: () => number = () => 1000,
): Promise<AccountsStoreFixture> {
  const facility = memoryFacility()
  const domain = await facility.open<{
    table(name: "connections"): ConnectorTable<ConnectionRecord>
    table(name: "clients"): ConnectorTable<ClientRecord>
    table(name: "removals"): ConnectorTable<RemovalRecord>
    close(): Promise<void>
  }>(CONNECTOR_ACCOUNTS_DOMAIN as never)
  const store = createConnectionStore({
    queue: createWriteQueue(),
    connections: domain.table("connections"),
    clients: domain.table("clients"),
    pendingRemovals: domain.table("removals"),
    now,
  })
  return {
    store,
    connections: domain.table("connections"),
    clients: domain.table("clients"),
    removals: domain.table("removals"),
    facility,
    close: () => domain.close(),
  }
}

export function memoryCredentials(): CredentialRecords & { records: Map<string, unknown> } {
  const records = new Map<string, unknown>()
  return {
    records,
    async readRecord(key) {
      return records.get(key) as { kind: string; payload?: unknown } | undefined
    },
    async modifyRecord(key, mutate) {
      const next = await mutate()
      if (next !== undefined) records.set(key, next)
      return next
    },
    async deleteRecord(key) {
      records.delete(key)
    },
  }
}

export const oauthRecord = (over: Partial<ConnectionRecord> = {}): ConnectionRecord => ({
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

export const fakeOAuthProvider = (
  over: Partial<OAuthConnectionProvider> = {},
): OAuthConnectionProvider => ({
  kind: "oauth",
  id: "acme",
  name: "Acme",
  oauth: {
    authorizationEndpoint: "https://as.test/authorize",
    tokenEndpoint: "https://as.test/token",
    revocationEndpoint: "https://as.test/revoke",
    identityScopes: ["openid"],
  },
  async identify(accessToken) {
    return { subject: `subject-${accessToken}`, email: `ann@acme.test` }
  },
  ...over,
})

export const fakeManagedProvider = (
  over: Partial<ManagedConnectionProvider<{ readonly mailbox: string }>> = {},
): ManagedConnectionProvider<{ readonly mailbox: string }> => ({
  kind: "managed",
  id: "proton",
  name: "Proton Mail",
  readiness: { read: () => ({ state: "ready" }), subscribe: () => () => {} },
  signIn: {
    begin: async () => ({
      first: { kind: "open-url", id: "go", url: "https://go.test" },
      submit: async () => ({ kind: "failed", reason: { en: "no" } }),
      end: async () => {},
    }),
  },
  accounts: { read: () => ({ kind: "active" }), subscribe: () => () => {} },
  open: async (account) => ({
    ok: true,
    access: { mailbox: `box-${account.subject}` },
    release: async () => {},
  }),
  remove: async () => ({ removed: true }),
  ...over,
})

export const fakeCredentialProvider = (
  over: Partial<CredentialConnectionProvider<unknown>> = {},
): CredentialConnectionProvider<unknown> => ({
  kind: "credential",
  id: "notes",
  name: "Notes",
  server: {
    kind: "asked",
    label: { en: "Notes URL", ja: "Notes の URL" },
    example: "https://notes.example.com",
  },
  fields: [
    {
      key: "api-key",
      kind: "secret",
      label: { en: "API key", ja: "API キー" },
      pattern: "^key-[a-z0-9]+$",
      maxLength: 40,
    },
    {
      key: "workspace",
      kind: "text",
      label: { en: "Workspace" },
      help: { en: "Leave it empty for the default." },
      required: false,
      maxLength: 20,
    },
  ],
  http: { secret: "api-key", authorization: { kind: "bearer" }, rejected: [401] },
  async verify() {
    return {
      ok: true,
      account: { subject: "t1:u1", email: "ann@notes.test", name: "Ann" },
      label: "Ann",
    }
  },
  open: (opened) => opened,
  ...over,
})

export const fakeSecretProvider = (
  over: Partial<SecretConnectionProvider<unknown>> = {},
): SecretConnectionProvider<unknown> => ({
  kind: "secret",
  id: "mcp-demo",
  name: "Demo",
  identity: "named",
  fields: [
    { key: "TOKEN", kind: "secret", label: { en: "Token" }, maxLength: 8192 },
    { key: "TEAM", kind: "secret", label: { en: "Team" }, maxLength: 64 },
  ],
  open: (opened) => opened,
  ...over,
})

export const asProvider = (provider: ConnectionProvider): ConnectionProvider => provider

export const responseOf = (status: number, body: unknown) => ({
  status,
  text: async () => JSON.stringify(body),
})

export const streamOf = (text: string) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text))
      controller.close()
    },
  })

export const fakeCredentialFetch = (
  handler: (url: string, init: Parameters<CredentialHttp["request"]>[0]) => Promise<Response>,
) => handler

export interface TestClock {
  now(): number
  later(ms: number, work: () => void): () => void
  advance(ms: number): void
}

export function testClock(start = 1000): TestClock {
  let now = start
  let nextId = 0
  const timers: {
    readonly at: number
    readonly id: number
    work: () => void
    cancelled: boolean
  }[] = []
  return {
    now: () => now,
    later(ms, work) {
      const id = ++nextId
      timers.push({ at: now + ms, id, work, cancelled: false })
      return () => {
        const timer = timers.find((entry) => entry.id === id)
        if (timer !== undefined) timer.cancelled = true
      }
    },
    advance(ms) {
      now += ms
      for (;;) {
        const due = timers
          .filter((timer) => !timer.cancelled && timer.at <= now)
          .sort((a, b) => a.at - b.at || a.id - b.id)[0]
        if (due === undefined) break
        timers.splice(timers.indexOf(due), 1)
        due.work()
      }
    },
  }
}

export async function accountsRuntimeFixture(
  options: {
    readonly connectors?: readonly AnyConnectorDefinition[]
    readonly oauthFetch?: OAuthFetch
    readonly credentialFetch?: CredentialFetch
    readonly deadline?: (ms: number) => AbortSignal
    readonly facility?: ReturnType<typeof memoryFacility>
    readonly credentials?: ReturnType<typeof memoryCredentials>
  } = {},
) {
  const facility = options.facility ?? memoryFacility()
  const domain = await facility.open<{
    table(name: "connections"): ConnectorTable<ConnectionRecord>
    table(name: "clients"): ConnectorTable<ClientRecord>
    table(name: "removals"): ConnectorTable<RemovalRecord>
    close(): Promise<void>
  }>(CONNECTOR_ACCOUNTS_DOMAIN as never)
  const clock = testClock()
  const credentials = options.credentials ?? memoryCredentials()
  const logs: string[] = []
  const connectors = options.connectors ?? []
  let connectionIds = 0
  let attemptIds = 0
  let secrets = 0
  const runtime = createConnectionAccounts({
    queue: createWriteQueue(),
    connections: domain.table("connections"),
    clients: domain.table("clients"),
    removals: domain.table("removals"),
    connectors: () => connectors,
    credentials,
    credentialsReady: () => true,
    oauthFetch:
      options.oauthFetch ??
      (async () => {
        throw new Error("no OAuth in this test")
      }),
    credentialFetch:
      options.credentialFetch ??
      (async () => {
        throw new Error("no HTTP in this test")
      }),
    now: clock.now,
    newConnectionId: () => `conn-${++connectionIds}`,
    newAttemptId: () => `att-${++attemptIds}`,
    secret: () => `secret-${++secrets}`,
    challenge: (verifier) => `challenge-${verifier}`,
    later: clock.later,
    deadline: options.deadline ?? ((ms) => AbortSignal.timeout(ms)),
    warn: (message) => logs.push(message),
  })
  return {
    runtime,
    credentials,
    clock,
    logs,
    facility,
    async close() {
      await runtime.dispose()
      await domain.close()
    },
  }
}
