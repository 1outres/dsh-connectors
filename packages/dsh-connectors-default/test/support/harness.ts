import { createHash, randomUUID } from "node:crypto"
import type {
  ConnectionInfo,
  ConnectionProvider,
  ConnectionView,
  ConnectorConnection,
  ConnectorDefinition,
  ConnectorInquiries,
  ConnectorJson,
  ConnectorRun,
  ConnectorSettingValues,
  ConnectorTool,
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
  Inquiry,
  InquiryAnswer,
  InquiryAnswerResult,
  InquiryOrigin,
  InquiryOwner,
  InquiryOwnerHandle,
  InquiryRequest,
  ManagedAccount,
  ManagedAnswer,
  ManagedConnectionProvider,
  OAuthAccess,
  SecretBytes,
} from "@loutres/dsh-connectors/contract"
import { SecretBytes as SecretBytesValue } from "@loutres/dsh-connectors/contract"
import type {
  HoldRecord,
  OutboxRecord,
  SenderPolicyRecord,
} from "../../src/mail/host/senders/domain"
import { createSenderLibrary } from "../../src/mail/host/senders/library"
import { createLock } from "../../src/mail/host/senders/lock"
import { createSenderStore, type SenderTable } from "../../src/mail/host/senders/store"
import type { MailRuntime } from "../../src/mail/service"
import type { SenderRuleChange, SenderUnknown } from "../../src/mail/shared/senders"
import type { MailSenders } from "../../src/mail/shared/source"

export interface StoredEvent {
  readonly key?: string
  readonly kind: string
  readonly occurredAt?: number
  readonly summary: string
  readonly ref?: ConnectorJson
  readonly own?: boolean
  readonly gap?: boolean
  readonly sender?: unknown
  readonly [key: string]: unknown
}

export interface ToolReplyResult {
  readonly folders?: readonly { readonly path: string }[]
  readonly messages?: readonly { readonly id: string }[]
  readonly [key: string]: unknown
}

export interface ToolReplyData {
  readonly status?: string
  readonly result?: ToolReplyResult | null
  readonly actionId?: string
  readonly expiresAt?: string
  readonly [key: string]: unknown
}

export interface ToolReply {
  readonly text: string
  readonly data: ToolReplyData
  readonly actionId?: string
}

export type TestEnvironment = {
  files: Map<string, Uint8Array>
  workspace: string
  readFile(path: string, options: { readonly maxBytes: number }): Promise<Uint8Array>
  writeFile(path: string, data: Uint8Array): Promise<void>
}

export const OWNER = { kind: "owner" }

export const botSubject = (id: string) => ({ kind: "bot" as const, id })

export const signal = () => new AbortController().signal

export const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

export function memoryEnvironment(): TestEnvironment {
  const files = new Map<string, Uint8Array>()
  return {
    files,
    workspace: "/home/bot/workspace",
    async readFile(path, options) {
      const data = files.get(path)
      if (data === undefined) throw new Error(`no such file ${path}`)
      if (data.byteLength > options.maxBytes) {
        throw new Error(`${path} is larger than ${options.maxBytes} bytes`)
      }
      return data
    },
    async writeFile(path, data) {
      files.set(path, data)
    },
  }
}

export function manualClock(start = 1_000_000) {
  let now = start
  let next = 0
  const timers = new Map<number, { at: number; work: () => void }>()
  const clock = {
    now: () => now,
    later(ms: number, work: () => void) {
      const id = next++
      timers.set(id, { at: now + ms, work })
      return () => {
        timers.delete(id)
      }
    },
    async advance(ms: number) {
      await settle()
      const target = now + ms
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0]
        if (due === undefined) break
        timers.delete(due[0])
        now = Math.max(now, due[1].at)
        due[1].work()
        await settle()
      }
      now = target
      await settle()
    },
    pending: () => timers.size,
  }
  return clock
}

function table<V>(): SenderTable<V> {
  const map = new Map<string, V>()
  return {
    get: (key) => map.get(key),
    entries: () => map.entries(),
    put: async (key, value) => {
      map.set(key, value)
    },
    delete: async (key) => map.delete(key),
  }
}

class FakeInquiries implements ConnectorInquiries {
  private next = 0
  private readonly records = new Map<string, Inquiry>()
  private readonly owners = new Map<string, InquiryOwner>()
  private readonly handles = new Map<string, InquiryOwnerHandle>()
  private readonly clock: { now(): number }

  constructor(clock: { now(): number }) {
    this.clock = clock
  }

  registerOwner(owner: InquiryOwner): InquiryOwnerHandle {
    this.owners.set(owner.id, owner)
    const handle: InquiryOwnerHandle = {
      open: async (request: Omit<InquiryRequest, "owner">) => this.openFor(owner.id, request),
      update: async (key, change) => {
        const existing = [...this.records.values()].find(
          (inquiry) => inquiry.owner === owner.id && inquiry.key === key,
        )
        if (existing === undefined) throw new Error(`no inquiry for ${key}`)
        const updated: Inquiry = {
          ...existing,
          ...(change.body === undefined ? {} : { body: change.body }),
          ...(change.data === undefined ? {} : { data: change.data }),
          updatedAt: this.clock.now(),
        }
        this.records.set(existing.id, updated)
        return updated
      },
      withdraw: async (key) => {
        const existing = [...this.records.values()].find(
          (inquiry) => inquiry.owner === owner.id && inquiry.key === key,
        )
        if (existing === undefined) return
        if (existing.status.state !== "open") return
        this.records.set(existing.id, {
          ...existing,
          status: { state: "withdrawn", at: this.clock.now() },
          updatedAt: this.clock.now(),
        })
      },
      list: () => [...this.records.values()].filter((inquiry) => inquiry.owner === owner.id),
      dispose: () => {
        this.handles.delete(owner.id)
      },
    }
    this.handles.set(owner.id, handle)
    return handle
  }

  private async openFor(owner: string, request: Omit<InquiryRequest, "owner">): Promise<Inquiry> {
    const now = this.clock.now()
    const inquiry: Inquiry = {
      id: `inquiry-${++this.next}`,
      owner,
      key: request.key,
      title: request.title,
      body: request.body,
      choices: request.choices,
      context: request.context,
      data: request.data,
      createdAt: now,
      updatedAt: now,
      expiresAt: now + request.ttlMs,
      status: { state: "open" },
    }
    this.records.set(inquiry.id, inquiry)
    return inquiry
  }

  open(): readonly Inquiry[] {
    return [...this.records.values()].filter((inquiry) => inquiry.status.state === "open")
  }

  subscribe(): () => void {
    return () => {}
  }

  openInquiries(): readonly Inquiry[] {
    return this.open()
  }

  get(inquiryId: string): Inquiry | undefined {
    return this.records.get(inquiryId)
  }

  async answer(
    inquiryId: string,
    choice: string,
    origin: InquiryOrigin,
  ): Promise<InquiryAnswerResult> {
    const inquiry = this.records.get(inquiryId)
    if (inquiry === undefined) return { ok: false, reason: "not-found" }
    if (inquiry.status.state !== "open") return { ok: false, reason: "closed" }
    if (!inquiry.choices.some((item) => item.id === choice)) {
      return { ok: false, reason: "unknown-choice" }
    }
    const answer: InquiryAnswer = { choice, at: this.clock.now(), origin }
    const answered: Inquiry = {
      ...inquiry,
      status: { state: "answered", answer },
      updatedAt: answer.at,
    }
    this.records.set(inquiryId, answered)
    const owner = this.owners.get(inquiry.owner)
    if (owner !== undefined) await owner.answered(answered, answer)
    return { ok: true, inquiry: answered }
  }
}

export interface FakeConnectionRecord extends ConnectionInfo {
  readonly authority:
    | { readonly kind: "oauth"; readonly issuer: string; readonly grantedScopes: readonly string[] }
    | { readonly kind: "credential"; readonly server: string }
    | { readonly kind: "managed"; readonly reference: ConnectorJson }
  readonly method: "oauth" | "credential" | "managed"
}

interface PrivateConnection {
  readonly values?: Readonly<Record<string, string>>
  readonly oauth?: {
    readonly clientId: string
    readonly clientSecret: string
    readonly tokenEndpoint: string
    readonly refreshToken?: string
    readonly accessToken?: string
    readonly expiresAt?: number
  }
  readonly managed?: ManagedAccount
}

interface ClientConfig {
  readonly clientId: string
  readonly clientSecret: string
}

export interface CallRequest {
  readonly botId: string
  readonly sessionId: string
  readonly caller: string
  readonly connectorId: string
  readonly tool: string
  readonly args: ConnectorJson
}

export interface LedgerAction {
  readonly id: string
  readonly botId: string
  readonly connectorId: string
  readonly tool: string
  readonly args: ConnectorJson
  readonly preview: {
    readonly title: string
    readonly fields: readonly { label: string; value: string }[]
    readonly body?: string
  }
  readonly snapshot?: ConnectorJson
  readonly connectionId?: string
  readonly createdAt: number
  readonly expiresAt: number
  status: {
    readonly state: "pending" | "approved" | "executing" | "succeeded" | "failed" | "rejected"
    readonly result?: ConnectorJson
    readonly text?: string
    readonly reason?: string
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function credentialValuesOf(request: Record<string, unknown>): Record<string, string> {
  const values = (request.values ?? {}) as Record<string, unknown>
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)]))
}

function makeCredentialHttp(
  server: string,
  scheme: {
    readonly secret: string
    readonly authorization:
      | { readonly kind: "bearer" }
      | { readonly kind: "header"; readonly name: string }
    readonly rejected: readonly number[]
  },
  values: Record<string, string>,
  onRejected: () => void,
): CredentialHttp {
  return {
    async request(input: CredentialRequest): Promise<CredentialResponse> {
      const secret = values[scheme.secret] ?? ""
      const headers: Record<string, string> = { ...input.headers }
      if (scheme.authorization.kind === "bearer") headers.authorization = `Bearer ${secret}`
      else headers[scheme.authorization.name] = secret
      let body: string | Uint8Array | undefined
      if (input.body !== undefined) {
        if (input.body.kind === "json") {
          body = JSON.stringify(input.body.value)
          headers["content-type"] = "application/json"
        } else {
          body = input.body.data
          headers["content-type"] = input.body.type
        }
      }
      const target =
        input.segments === undefined
          ? new URL(input.path === "" ? server : `${server}${input.path}`)
          : (() => {
              const url = new URL(server)
              const path = input.segments.map((segment) => encodeURIComponent(segment)).join("/")
              url.pathname = `${url.pathname.replace(/\/$/, "")}/${path}`
              return url
            })()
      for (const [key, value] of Object.entries(input.query ?? {})) {
        const values = typeof value === "string" ? [value] : value
        for (const item of values) target.searchParams.append(key, item)
      }
      const response = await fetch(target, {
        method: input.method,
        headers,
        ...(body === undefined ? {} : { body: body as BodyInit }),
        redirect: "manual",
        signal: AbortSignal.any([input.signal, AbortSignal.timeout(input.timeoutMs)]),
      })
      if (scheme.rejected.includes(response.status)) onRejected()
      const buffer = new Uint8Array(await response.arrayBuffer())
      const truncated = buffer.byteLength > input.maxResponseBytes
      const responseHeaders: Record<string, string> = {}
      response.headers.forEach((value, name) => {
        responseHeaders[name.toLowerCase()] = value
      })
      return {
        status: response.status,
        headers: responseHeaders,
        body: truncated ? buffer.slice(0, input.maxResponseBytes) : buffer,
        truncated,
      }
    },
  }
}

export function connectionsSetup(options: {
  readonly providers: readonly ConnectionProvider[]
  readonly connectors:
    | readonly ConnectorDefinition<unknown, unknown>[]
    | ((senders: MailSenders) => readonly ConnectorDefinition<unknown, unknown>[])
  readonly fetch?: (
    url: string,
    init: { readonly headers: Readonly<Record<string, string>>; readonly signal: AbortSignal },
  ) => Promise<{ readonly status: number; json(): Promise<unknown> }>
  readonly environment?: TestEnvironment
  readonly now?: () => number
}) {
  const clock = manualClock(options.now?.() ?? 1_000_000)
  const environment = options.environment ?? memoryEnvironment()
  const connectorMap = new Map<string, ConnectorDefinition<unknown, unknown>>()
  const providerMap = new Map<string, ConnectionProvider>()
  const updateManagedStatuses = () => {
    for (const record of connections) {
      if (record.method !== "managed") continue
      const provider = providerMap.get(record.provider)
      if (provider?.kind !== "managed") continue
      const state = provider.accounts.read(record.account.subject)
      if (state.kind === "signed-out" || state.kind === "failing" || state.kind === "missing") {
        setStatus(record.id, "needs-reauth", state.kind)
      } else if (state.kind === "active") {
        setStatus(record.id, "active")
      }
    }
  }
  const connections: FakeConnectionRecord[] = []
  const privateConnections = new Map<string, PrivateConnection>()
  const clientConfigs = new Map<string, ClientConfig>()
  const oauthAttempts = new Map<
    string,
    {
      readonly request: Record<string, unknown>
      readonly redirectUri: string
      readonly verifier: string
      readonly providerId: string
    }
  >()
  const managedAttempts = new Map<
    string,
    {
      readonly session: Awaited<ReturnType<ManagedConnectionProvider<unknown>["signIn"]["begin"]>>
      readonly request: Record<string, unknown>
      readonly providerId: string
      stepId: string
      step: unknown
      problem?: unknown
      state?: { readonly kind: string }
      live: boolean
    }
  >()
  const log: string[] = []
  let connectionCounter = 0
  let actionCounter = 0
  const actions: LedgerAction[] = []
  const settings = new Map<
    string,
    Map<string, { enabled?: boolean; values?: Record<string, unknown> }>
  >()
  const permissions = new Map<
    string,
    { connectorId: string; tool: string; permission: string; connectionId?: string }
  >()
  const eventCursors = new Map<string, ConnectorJson>()
  const unreadEvents = new Map<string, StoredEvent[]>()
  const clocks = clock

  let fakeInquiries: FakeInquiries | undefined
  let senderLibrary: ReturnType<typeof createSenderLibrary> | undefined
  function requireInquiries(): FakeInquiries {
    if (fakeInquiries === undefined) throw new Error("no inquiries in this setup")
    return fakeInquiries
  }
  function requireSenderLibrary(): ReturnType<typeof createSenderLibrary> {
    if (senderLibrary === undefined) throw new Error("no sender library in this setup")
    return senderLibrary
  }
  const senderOwner = {
    id: "test-senders",
    async answered(inquiry: Inquiry, answer: InquiryAnswer): Promise<void> {
      await requireSenderLibrary().answered(inquiry, answer)
    },
    async expired(inquiry: Inquiry): Promise<void> {
      await requireSenderLibrary().expired(inquiry)
    },
  }

  const registerConnector = (definition: ConnectorDefinition<unknown, unknown>) => {
    connectorMap.set(definition.id, definition)
  }
  const registerProvider = (provider: ConnectionProvider) => {
    providerMap.set(provider.id, provider)
  }
  for (const provider of options.providers) {
    registerProvider(provider)
    if (provider.kind === "managed") provider.accounts.subscribe(updateManagedStatuses)
  }

  const infoOf = (record: FakeConnectionRecord): ConnectionInfo => ({
    id: record.id,
    provider: record.provider,
    method: record.method,
    services: record.services,
    label: record.label,
    account: {
      subject: record.account.subject,
      ...(record.account.email === undefined ? {} : { email: record.account.email }),
      ...(record.account.name === undefined ? {} : { name: record.account.name }),
    },
    status: record.status,
    ...(record.statusReason === undefined ? {} : { statusReason: record.statusReason }),
    createdAt: record.createdAt,
    authorizedAt: record.authorizedAt,
  })

  const viewOf = (record: FakeConnectionRecord) => ({
    ...infoOf(record),
    account: { ...record.account },
    ...(record.method === "oauth"
      ? { grantedScopes: record.authority.kind === "oauth" ? record.authority.grantedScopes : [] }
      : {}),
    ...(record.method === "credential"
      ? {
          server: record.authority.kind === "credential" ? record.authority.server : "",
          parameters: {},
        }
      : {}),
  })

  const setStatus = (id: string, status: FakeConnectionRecord["status"], reason?: string) => {
    const index = connections.findIndex((item) => item.id === id)
    if (index < 0) return
    const current = connections[index]
    if (current === undefined) return
    connections[index] = {
      ...current,
      status,
      ...(reason === undefined ? {} : { statusReason: { en: reason } }),
    }
  }

  const connectionStore = {
    list: () => connections,
    get: (id: string) => connections.find((item) => item.id === id),
    setStatus,
    isAssigned: () => true,
  }

  const oauthToken = async (record: FakeConnectionRecord, refresh: boolean) => {
    const secret = privateConnections.get(record.id)
    const oauth = secret?.oauth
    if (oauth === undefined) throw new Error("no OAuth connection")
    if (!refresh && oauth.accessToken !== undefined && (oauth.expiresAt ?? 0) > clock.now()) {
      return oauth.accessToken
    }
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: oauth.refreshToken ?? "",
      client_id: oauth.clientId,
      client_secret: oauth.clientSecret,
    })
    const response = await fetch(oauth.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    })
    if (response.status !== 200) {
      setStatus(record.id, "needs-reauth", "the account must be signed in again")
      throw new Error("the account must be signed in again")
    }
    const grant = (await response.json()) as {
      readonly access_token: string
      readonly expires_in?: number
    }
    privateConnections.set(record.id, {
      ...secret,
      oauth: {
        ...oauth,
        accessToken: grant.access_token,
        expiresAt: clock.now() + (grant.expires_in ?? 3600) * 1000,
      },
    })
    return grant.access_token
  }

  const oauthConnection = (record: FakeConnectionRecord): ConnectorConnection<OAuthAccess> => ({
    info: infoOf(record),
    access: {
      token: (request) => oauthToken(record, request?.refresh === true),
      reject: async (reason) => {
        setStatus(record.id, "needs-reauth", reason.en)
      },
    },
  })

  const openConnection = async (
    record: FakeConnectionRecord,
    signal: AbortSignal,
  ): Promise<{ readonly connection: ConnectorConnection<unknown>; release(): Promise<void> }> => {
    if (record.status !== "active") {
      throw new Error("the account must be signed in again")
    }
    if (record.method === "oauth") {
      return {
        connection: oauthConnection(record),
        release: async () => {},
      }
    }
    if (record.method === "credential") {
      const provider = providerMap.get(record.provider)
      if (provider?.kind !== "credential") throw new Error("no credential provider")
      const secret = privateConnections.get(record.id)
      const values = secret?.values ?? {}
      const server = record.authority.kind === "credential" ? record.authority.server : ""
      const http = makeCredentialHttp(server, provider.http, values, () => {
        setStatus(record.id, "needs-reauth", "the key was refused")
      })
      const access = provider.open({
        info: infoOf(record),
        server,
        parameters: {},
        http,
      })
      return {
        connection: { info: infoOf(record), access },
        release: async () => {},
      }
    }
    const provider = providerMap.get(record.provider)
    if (provider?.kind !== "managed") throw new Error("no managed provider")
    const secret = privateConnections.get(record.id)
    const account = secret?.managed
    if (account === undefined) throw new Error("no managed account")
    const opened = await provider.open(account, signal)
    if (!opened.ok) throw new Error(opened.reason)
    return {
      connection: { info: infoOf(record), access: opened.access },
      release: () => opened.release(),
    }
  }

  const senderTables = {
    policies: table<SenderPolicyRecord>(),
    holds: table<HoldRecord>(),
    outbox: table<OutboxRecord>(),
  }
  fakeInquiries = new FakeInquiries(clock)
  const handle = fakeInquiries.registerOwner(senderOwner)
  const store = createSenderStore({
    queue: { run: async (job) => job() },
    policies: senderTables.policies,
    holds: senderTables.holds,
    outbox: senderTables.outbox,
    now: clock.now,
  })
  senderLibrary = createSenderLibrary(
    {
      store,
      lock: createLock(),
      now: clock.now,
      maxHeld: 3,
      connectorName: (id) => connectorMap.get(id)?.name.en,
    },
    handle,
  )
  const connectorDefs =
    typeof options.connectors === "function"
      ? options.connectors(senderLibrary)
      : options.connectors
  for (const connector of connectorDefs) registerConnector(connector)
  const syncSenders = async () => {
    await requireSenderLibrary().sync(connections.map((connection) => connection.id))
  }

  const senderPolicies = {
    setUnknown: (connectionId: string, unknown: SenderUnknown) =>
      requireSenderLibrary().setUnknown(connectionId, unknown),
    putRules: (
      connectionId: string,
      rules: readonly { match: unknown; verdict: string }[],
      origin: { kind?: string; surface?: string },
    ) =>
      requireSenderLibrary().putRules(connectionId, rules, {
        surface: origin.surface ?? origin.kind ?? "web",
      }),
    inquiries: () =>
      requireSenderLibrary()
        .holds()
        .map((record) => {
          const inquiry = requireInquiries()
            .openInquiries()
            .find((item) => item.key === record.key)
          return {
            id: inquiry?.id ?? record.key,
            key: record.key,
            connectionId: record.connectionId,
            connectorId: record.connectorId,
            address: record.address,
            arrived: record.arrived,
            held: record.held.length,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
            status: { state: "pending" as const },
          }
        }),
    answer: (inquiryId: string, choice: string, origin: { kind?: string; surface?: string }) =>
      requireInquiries().answer(inquiryId, choice, {
        surface: origin.surface ?? origin.kind ?? "web",
      }),
  }

  const ensureOAuthClient = (providerId: string): ClientConfig => {
    const client = clientConfigs.get(providerId)
    if (client === undefined) throw new Error(`no OAuth client for ${providerId}`)
    return client
  }

  const panel = {
    async configureClient(
      _owner: unknown,
      providerId: string,
      change: { clientId: string; clientSecret: { op: string; value?: string } },
    ) {
      if (change.clientSecret.op !== "set" || change.clientSecret.value === undefined) {
        throw new Error("the client secret must be set")
      }
      clientConfigs.set(providerId, {
        clientId: change.clientId,
        clientSecret: change.clientSecret.value,
      })
      return { kind: "configured", clientId: change.clientId, secretSet: true, configured: true }
    },
    async authorize(_owner: unknown, request: Record<string, unknown>) {
      const providerId = String(request.provider)
      const provider = providerMap.get(providerId)
      if (provider === undefined || provider.kind !== "oauth")
        throw new Error(`no OAuth provider ${providerId}`)
      const client = ensureOAuthClient(providerId)
      const origin = String(request.origin ?? "https://dsh.example")
      const redirectUri = `${origin}/bot-core/oauth/callback`
      const verifier = randomUUID().replaceAll("-", "")
      const challenge = createHash("sha256").update(verifier).digest("base64url")
      const state = randomUUID()
      const services =
        (request.services as readonly string[] | undefined) ??
        [...connectorMap.values()]
          .filter((connector) => connector.accounts?.provider === providerId)
          .map((connector) => connector.id)
      const scopes = new Set<string>(provider.oauth.identityScopes)
      for (const service of services) {
        const connector = connectorMap.get(service)
        if (connector?.accounts?.kind === "oauth" && connector.accounts.provider === providerId) {
          for (const scope of connector.accounts.scopes) scopes.add(scope)
        }
      }
      const url = new URL(provider.oauth.authorizationEndpoint)
      url.searchParams.set("client_id", client.clientId)
      url.searchParams.set("redirect_uri", redirectUri)
      url.searchParams.set("response_type", "code")
      url.searchParams.set("scope", [...scopes].join(" "))
      url.searchParams.set("state", state)
      url.searchParams.set("code_challenge", challenge)
      url.searchParams.set("code_challenge_method", "S256")
      for (const [key, value] of Object.entries(provider.oauth.authorizationParameters ?? {})) {
        url.searchParams.set(key, value)
      }
      oauthAttempts.set(state, {
        request: { ...request, services, redirectUri, providerId },
        redirectUri,
        verifier,
        providerId,
      })
      return { url: url.href, state, redirectUri }
    },
    async callback(params: URLSearchParams) {
      const state = params.get("state") ?? ""
      const attempt = oauthAttempts.get(state)
      if (attempt === undefined) return { ok: false, reason: "no sign-in attempt" }
      const providerId = String(attempt.request.provider)
      const provider = providerMap.get(providerId)
      if (provider === undefined || provider.kind !== "oauth")
        return { ok: false, reason: "no OAuth provider" }
      const client = ensureOAuthClient(providerId)
      const error = params.get("error")
      if (error !== null) return { ok: false, reason: error }
      const code = params.get("code") ?? ""
      const tokenResponse = await fetch(provider.oauth.tokenEndpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: attempt.redirectUri,
          client_id: client.clientId,
          client_secret: client.clientSecret,
          code_verifier: attempt.verifier,
        }),
      })
      if (tokenResponse.status !== 200) return { ok: false, reason: "token exchange failed" }
      const grant = (await tokenResponse.json()) as {
        readonly access_token: string
        readonly refresh_token?: string
        readonly expires_in?: number
        readonly scope?: string
      }
      const account =
        provider.identify === undefined
          ? {
              subject: String(attempt.request.subject ?? "subject"),
              ...(typeof attempt.request.email === "string"
                ? { email: attempt.request.email }
                : {}),
            }
          : await provider.identify(grant.access_token, signal())
      const existingId =
        typeof attempt.request.connectionId === "string" ? attempt.request.connectionId : undefined
      const existing =
        existingId === undefined ? undefined : connections.find((item) => item.id === existingId)
      const services = Array.isArray(attempt.request.services)
        ? attempt.request.services.map(String)
        : []
      const scopes = (grant.scope ?? "").split(/\s+/).filter((item) => item !== "")
      const now = clock.now()
      const id = existing?.id ?? `conn-${++connectionCounter}`
      const record: FakeConnectionRecord = {
        id,
        provider: providerId,
        method: "oauth",
        services,
        label: account.email ?? account.name ?? account.subject,
        account,
        status: "active",
        createdAt: existing?.createdAt ?? now,
        authorizedAt: now,
        authority: { kind: "oauth", issuer: provider.oauth.tokenEndpoint, grantedScopes: scopes },
      }
      const index = connections.findIndex((item) => item.id === id)
      if (index < 0) connections.push(record)
      else connections[index] = record
      privateConnections.set(id, {
        oauth: {
          clientId: client.clientId,
          clientSecret: client.clientSecret,
          tokenEndpoint: provider.oauth.tokenEndpoint,
          ...(grant.refresh_token === undefined ? {} : { refreshToken: grant.refresh_token }),
          accessToken: grant.access_token,
          expiresAt: now + (grant.expires_in ?? 3600) * 1000,
        },
      })
      await syncSenders()
      return { ok: true, connection: viewOf(record) }
    },
    snapshot() {
      return {
        providers: [...providerMap.values()].map((provider) => ({
          services: [...connectorMap.values()]
            .filter((connector) => connector.accounts?.provider === provider.id)
            .map((connector) => ({
              connectorId: connector.id,
              scopes: connector.accounts?.kind === "oauth" ? connector.accounts.scopes : [],
            })),
          id: provider.id,
          name: provider.name,
          kind: provider.kind,
          ...(provider.kind !== "oauth"
            ? {}
            : {
                oauth: {
                  authorizationEndpoint: provider.oauth.authorizationEndpoint,
                  tokenEndpoint: provider.oauth.tokenEndpoint,
                  configured: clientConfigs.has(provider.id),
                  clientId: clientConfigs.get(provider.id)?.clientId,
                  secretSet: clientConfigs.has(provider.id),
                },
              }),
        })),
        connections: connections.map((record) => ({
          ...viewOf(record),
          values: undefined,
        })),
      }
    },
    async connectCredential(_owner: unknown, request: Record<string, unknown>) {
      const providerId = String(request.provider)
      const provider = providerMap.get(providerId)
      if (provider?.kind !== "credential")
        return { connected: false, reason: { en: "no credential provider" } }
      const values = credentialValuesOf(request)
      const server = String(request.server ?? "")
      const parameters = Object.fromEntries(
        Object.entries(values).filter(([key]) => key !== provider.http.secret),
      )
      const http = makeCredentialHttp(server, provider.http, values, () => {})
      const verification = await provider.verify(
        { server, parameters, http },
        new AbortController().signal,
      )
      if (!verification.ok) return { connected: false, reason: verification.reason }
      const account = verification.account ?? { subject: server }
      const host = new URL(server)
      const where = host.port === "" ? host.hostname : `${host.hostname}:${host.port}`
      const label = `${verification.label ?? account.email ?? account.subject} (${where})`
      const now = clock.now()
      const id = `conn-${++connectionCounter}`
      const record: FakeConnectionRecord = {
        id,
        provider: providerId,
        method: "credential",
        services: Array.isArray(request.services) ? request.services.map(String) : [],
        label,
        account,
        status: "active",
        createdAt: now,
        authorizedAt: now,
        authority: { kind: "credential", server },
      }
      connections.push(record)
      privateConnections.set(id, { values })
      await syncSenders()
      return { connected: true, view: viewOf(record) }
    },
    async begin(_owner: unknown, request: Record<string, unknown>) {
      const providerId = String(request.provider)
      const provider = providerMap.get(providerId)
      if (provider?.kind !== "managed") throw new Error(`no managed provider ${providerId}`)
      const existing =
        typeof request.connectionId === "string"
          ? connections.find((item) => item.id === request.connectionId)
          : undefined
      const session = await provider.signIn.begin(
        existing === undefined
          ? {}
          : {
              again: {
                connectionId: existing.id,
                subject: existing.account.subject,
                reference:
                  existing.authority.kind === "managed" ? existing.authority.reference : {},
              },
            },
        new AbortController().signal,
      )
      const id = `attempt-${managedAttempts.size + 1}`
      managedAttempts.set(id, {
        session,
        request,
        providerId,
        stepId: session.first.id,
        step: session.first,
        live: true,
      })
      return { id, step: session.first }
    },
    async submit(
      _owner: unknown,
      attemptId: string,
      stepId: string,
      input: { values?: Record<string, unknown> },
    ) {
      const attempt = managedAttempts.get(attemptId)
      if (attempt === undefined) throw new Error("no sign-in attempt")
      const values = input.values ?? {}
      const step = attempt.stepId
      const secretKeys = new Set<string>()
      if (step === "signin") {
        secretKeys.add("password")
      } else if (step === "code") {
        secretKeys.add("code")
      } else if (step === "verify") {
        secretKeys.add("password")
      }
      const text: Record<string, string> = {}
      const secrets: Record<string, SecretBytes> = {}
      for (const [key, value] of Object.entries(values)) {
        if (secretKeys.has(key)) {
          secrets[key] = SecretBytesValue.from(new TextEncoder().encode(String(value)))
        } else {
          text[key] = String(value)
        }
      }
      const answer: ManagedAnswer = { text, secrets }
      const turn = await attempt.session.submit(stepId, answer, new AbortController().signal)
      if (turn.kind === "step") {
        managedAttempts.set(attemptId, {
          ...attempt,
          stepId: turn.step.id,
          step: turn.step,
          ...(turn.problem === undefined ? {} : { problem: turn.problem }),
        })
        return {
          kind: "step",
          step: turn.step,
          ...(turn.problem === undefined ? {} : { problem: turn.problem }),
        }
      }
      if (turn.kind === "failed") {
        managedAttempts.set(attemptId, { ...attempt, live: false, problem: turn.reason })
        return { kind: "failed", reason: turn.reason }
      }
      await attempt.session.end("kept")
      managedAttempts.set(attemptId, {
        ...attempt,
        live: false,
        state: { kind: "connected" },
      })
      const now = clock.now()
      const existingId =
        typeof attempt.request.connectionId === "string" ? attempt.request.connectionId : undefined
      const existing =
        existingId === undefined ? undefined : connections.find((item) => item.id === existingId)
      const id = existing?.id ?? `conn-${++connectionCounter}`
      const record: FakeConnectionRecord = {
        id,
        provider: attempt.providerId,
        method: "managed",
        services: Array.isArray(attempt.request.services)
          ? attempt.request.services.map(String)
          : [],
        label: turn.account.email ?? turn.account.name ?? turn.account.subject,
        account: turn.account,
        status: "active",
        createdAt: existing?.createdAt ?? now,
        authorizedAt: now,
        authority: { kind: "managed", reference: turn.reference },
      }
      const index = connections.findIndex((item) => item.id === id)
      if (index < 0) connections.push(record)
      else connections[index] = record
      privateConnections.set(id, {
        managed: { connectionId: id, subject: turn.account.subject, reference: turn.reference },
      })
      updateManagedStatuses()
      await syncSenders()
      return {
        kind: "done",
        account: turn.account,
        reference: turn.reference,
        connection: viewOf(record),
      }
    },
    async cancel(_owner: unknown, attemptId: string) {
      const attempt = managedAttempts.get(attemptId)
      if (attempt === undefined) return
      managedAttempts.delete(attemptId)
      await attempt.session.end("discarded")
    },
    async disconnect(_owner: unknown, connectionId: string) {
      const record = connections.find((item) => item.id === connectionId)
      if (record !== undefined && record.method === "managed") {
        const provider = providerMap.get(record.provider)
        if (provider?.kind === "managed") {
          const account = privateConnections.get(connectionId)?.managed
          if (account !== undefined) {
            const removed = await provider.remove(account, new AbortController().signal)
            if (!removed.removed) return { connectionId, revoked: false }
          }
        }
      }
      const index = connections.findIndex((item) => item.id === connectionId)
      if (index >= 0) connections.splice(index, 1)
      privateConnections.delete(connectionId)
      return { connectionId, revoked: true }
    },
  }

  const findConnection = (
    connector: ConnectorDefinition<unknown, unknown>,
    args: ConnectorJson,
  ) => {
    const rule = connector.accounts
    if (rule === undefined) return undefined
    const recordArgs =
      typeof args === "object" && args !== null && !Array.isArray(args)
        ? (args as Record<string, ConnectorJson>)
        : {}
    const wanted = typeof recordArgs.account === "string" ? recordArgs.account : undefined
    if (wanted === undefined) throw new Error("the account argument is needed")
    const record = connections.find(
      (connection) =>
        connection.provider === rule.provider &&
        connection.status === "active" &&
        (connection.label === wanted ||
          connection.account.email === wanted ||
          connection.account.name === wanted),
    )
    if (record === undefined) throw new Error(`no account named ${wanted}`)
    return record
  }

  const compileRun = async (
    connector: ConnectorDefinition<unknown, unknown>,
    tool: ConnectorTool<unknown, undefined>,
    _args: ConnectorJson,
    signal: AbortSignal,
    trigger: ConnectorRun<unknown, undefined>["trigger"],
    record: FakeConnectionRecord | undefined,
  ): Promise<{ readonly run: ConnectorRun<unknown, undefined>; release(): Promise<void> }> => {
    let release = async () => {}
    let connection: ConnectorConnection<unknown> | undefined
    if (record !== undefined) {
      const opened = await openConnection(record, signal)
      connection = opened.connection
      release = opened.release
    }
    const files = {
      root: environment.workspace,
      readFile: (path: string, options: { readonly maxBytes: number }) =>
        environment.readFile(path, options),
      writeFile: (path: string, data: Uint8Array) => environment.writeFile(path, data),
    }
    const run: ConnectorRun<unknown, undefined> = {
      target: {
        kind: "bot",
        id: "b1",
        title: "Mia",
        capabilities: ["files.read", "files.write"],
      } as never,
      entry: {
        id: "entry-1",
        source: { id: "catalog", input: { connector: connector.id } },
        scope: { kind: "global" },
      } as never,
      settings: (settings.get("b1")?.get(connector.id)?.values ?? {}) as Readonly<
        Record<string, string | number | boolean>
      >,
      signal,
      trigger,
      attachment: undefined,
      ...(connection === undefined ? {} : { connection }),
      capability: ((key: string) => {
        if (key === "files.read" || key === "files.write") return files
        throw new Error(`no capability ${key}`)
      }) as ConnectorRun<unknown, undefined>["capability"],
      caller: {
        sessionId: "main-1",
        admitImage: async () => ({ ok: false, reason: "images are not used in this test" }),
      } as never,
    }
    void tool
    return { run, release }
  }

  const permissionOf = (
    tool: ConnectorTool<unknown, undefined>,
    targetKind: string,
    connector: ConnectorDefinition<unknown, unknown>,
    record: FakeConnectionRecord | undefined,
  ) => {
    if (record !== undefined) {
      const override = [...permissions.values()].find(
        (item) =>
          item.connectorId === connector.id &&
          (item.connectionId === undefined || item.connectionId === record.id),
      )
      if (override !== undefined) return override.permission
    }
    const byKind = [...permissions.values()].find(
      (item) =>
        item.connectorId === connector.id && item.tool === "*" && item.connectionId === undefined,
    )
    if (byKind !== undefined) return byKind.permission
    return tool.permission.byTargetKind?.[targetKind] ?? tool.permission.default
  }

  const call = async (request: CallRequest, signal: AbortSignal): Promise<ToolReply> => {
    const connector = connectorMap.get(request.connectorId)
    if (connector === undefined) throw new Error(`no connector ${request.connectorId}`)
    const tool = connector.tools.find((item) => item.name === request.tool)
    if (tool === undefined) throw new Error(`no tool ${request.tool}`)
    const record = findConnection(connector, request.args)
    const permission = permissionOf(tool, "bot", connector, record)
    if (permission === "disallow") throw new Error(`${request.tool} is not allowed`)
    if (permission === "ask") {
      const prepared = await compileRun(
        connector,
        tool,
        request.args as never,
        signal,
        { kind: "call" },
        record,
      )
      let snapshot: ConnectorJson | undefined
      try {
        if (tool.snapshot !== undefined) {
          snapshot = await tool.snapshot(request.args as never, prepared.run)
        }
        const described = tool.preview(request.args as never, snapshot)
        const fields = [
          ...(record === undefined || connector.accounts === undefined
            ? []
            : [
                {
                  label: "Account",
                  value:
                    record.account.email === undefined || record.account.email === record.label
                      ? record.label
                      : `${record.label} <${record.account.email}>`,
                },
              ]),
          ...described.fields,
        ]
        const preview = { ...described, fields }
        const action: LedgerAction = {
          id: `action-${++actionCounter}`,
          botId: request.botId,
          connectorId: connector.id,
          tool: tool.name,
          args: request.args,
          preview,
          ...(snapshot === undefined ? {} : { snapshot }),
          ...(record === undefined ? {} : { connectionId: record.id }),
          createdAt: clock.now(),
          expiresAt: clock.now() + (tool.ask?.ttlMs ?? 24 * 60 * 60_000),
          status: { state: "pending" },
        }
        actions.push(action)
        return {
          text: `Awaiting the user's approval: action ${action.id} (${connector.id}_${tool.name}: ${preview.title})`,
          data: {
            status: "awaiting-approval",
            actionId: action.id,
            expiresAt: new Date(action.expiresAt).toISOString(),
          },
          actionId: action.id,
        }
      } finally {
        await prepared.release()
      }
    }
    const prepared = await compileRun(
      connector,
      tool,
      request.args,
      signal,
      { kind: "call" },
      record,
    )
    try {
      const output = (await tool.execute(request.args as never, prepared.run)) as {
        text?: string
        data?: ConnectorJson
      }
      return {
        text:
          [
            output.text ?? "",
            output.data === undefined ? "" : `Result:\n${JSON.stringify(output.data, null, 2)}`,
          ]
            .filter(Boolean)
            .join("\n\n") || `${tool.name} ran.`,
        data: { status: "done", result: (output.data ?? null) as ToolReplyResult | null },
      }
    } finally {
      await prepared.release()
    }
  }

  const recordDecision = async (request: {
    readonly botId: string
    readonly actionId: string
    readonly decision: string
    readonly origin: unknown
  }) => {
    const action = actions.find((item) => item.id === request.actionId)
    if (action === undefined) return { ok: false as const, code: "not-found" as const }
    if (action.status.state !== "pending")
      return { ok: false as const, code: "settled" as const, state: action.status.state, action }
    if (request.decision === "reject") {
      action.status = { state: "rejected" }
      return { ok: true as const, action }
    }
    action.status = { state: "approved" }
    const connector = connectorMap.get(action.connectorId)
    if (connector === undefined) throw new Error(`no connector ${action.connectorId}`)
    const tool = connector.tools.find((item) => item.name === action.tool)
    if (tool === undefined) throw new Error(`no tool ${action.tool}`)
    const record =
      action.connectionId === undefined
        ? undefined
        : connections.find((item) => item.id === action.connectionId)
    const signal = new AbortController().signal
    try {
      if (tool.recheck !== undefined) {
        const prepared = await compileRun(
          connector,
          tool,
          action.args as never,
          signal,
          {
            kind: "approval",
            approvedAt: clock.now(),
            ...(action.snapshot === undefined ? {} : { snapshot: action.snapshot }),
          },
          record,
        )
        try {
          const result = await tool.recheck(action.args as never, prepared.run)
          if (!result.proceed) throw new Error(result.reason)
        } finally {
          await prepared.release()
        }
      }
      const prepared = await compileRun(
        connector,
        tool,
        action.args,
        signal,
        {
          kind: "approval",
          approvedAt: clock.now(),
          ...(action.snapshot === undefined ? {} : { snapshot: action.snapshot }),
        },
        record,
      )
      try {
        const output = (await tool.execute(action.args as never, prepared.run)) as {
          text?: string
          data?: ConnectorJson
        }
        action.status = {
          state: "succeeded",
          result: output.data ?? null,
          ...(output.text === undefined ? {} : { text: output.text }),
        }
      } finally {
        await prepared.release()
      }
    } catch (error) {
      action.status = { state: "failed", reason: messageOf(error) }
    }
    return { ok: true as const, action }
  }

  const ledger = {
    list: (botId?: string) =>
      actions.filter((action) => botId === undefined || action.botId === botId),
    get: (id: string) => actions.find((action) => action.id === id),
    all: () => actions,
  }

  const broker = { call, recordDecision }

  const settingsStore = {
    configure: async (
      subject: { readonly id: string },
      connector: ConnectorDefinition<unknown, unknown>,
      change: { enabled?: boolean; values?: Record<string, unknown>; events?: string },
    ) => {
      let entries = settings.get(subject.id)
      if (entries === undefined) {
        entries = new Map()
        settings.set(subject.id, entries)
      }
      entries.set(connector.id, change)
    },
  }

  const readiness = {
    state(_botId: string, connectorId: string) {
      const entered = settings.get("b1")?.get(connectorId)
      if (entered?.enabled !== true) return { state: "disabled" as const }
      const connector = connectorMap.get(connectorId)
      if (connector?.accounts !== undefined) {
        const usable = connections.filter(
          (connection) =>
            connection.provider === connector.accounts?.provider && connection.status === "active",
        )
        if (usable.length === 0) {
          return {
            state: "unavailable" as const,
            cause: "accounts" as const,
            reason: "connect an account",
          }
        }
      }
      return { state: "ready" as const }
    },
  }

  const eventStore = {
    cursor: (connectionId: string, connectorId: string) =>
      eventCursors.get(`${connectionId}\u0000${connectorId}`),
    unread: (botId: string, connectorId: string): StoredEvent[] =>
      unreadEvents.get(`${botId}\u0000${connectorId}`) ?? [],
  }

  const pollAll = async () => {
    for (const connector of connectorMap.values()) {
      if (connector.events === undefined) continue
      if (connector.accounts === undefined) continue
      const rule = connector.accounts
      for (const record of connections) {
        if (record.provider !== rule.provider || record.status !== "active") continue
        const key = `${record.id}\u0000${connector.id}`
        const configuredSettings = {
          ...(connector.settings === undefined
            ? {}
            : Object.fromEntries(connector.settings.map((field) => [field.key, field.default]))),
          ...((settings.get("b1")?.get(connector.id)?.values ?? {}) as ConnectorSettingValues),
        }
        let connection: ConnectorConnection<unknown>
        let release = async () => {}
        try {
          const opened = await openConnection(record, new AbortController().signal)
          connection = opened.connection
          release = opened.release
        } catch {
          continue
        }
        try {
          const result = await connector.events.poll(
            { connection, signal: new AbortController().signal, settings: configuredSettings },
            eventCursors.get(key),
          )
          eventCursors.set(key, result.cursor)
          const list = unreadEvents.get(`b1\u0000${connector.id}`) ?? []
          for (const event of result.events) {
            if ((event as { own?: boolean }).own !== true) list.push(event as StoredEvent)
          }
          if (result.gap !== undefined) {
            list.push({
              key: `gap:${connector.id}:${record.id}`,
              kind: `${connector.id}.gap`,
              occurredAt: clock.now(),
              summary: result.gap,
              ref: null,
              gap: true,
            } as StoredEvent)
          }
          unreadEvents.set(`b1\u0000${connector.id}`, list)
        } catch (error) {
          log.push(`poll ${connector.id}: ${messageOf(error)}`)
        } finally {
          await release()
        }
      }
    }
  }

  const poller = () => {
    let disposed = false
    let cancel: (() => void) | undefined
    const schedule = () => {
      if (disposed) return
      const interval = Math.min(
        ...[...connectorMap.values()].flatMap((connector) =>
          connector.events === undefined ? [] : [connector.events.intervalMs],
        ),
        60_000,
      )
      cancel = clock.later(interval, () => {
        void pollAll().then(schedule)
      })
    }
    return {
      sync() {
        schedule()
        void pollAll()
      },
      dispose() {
        disposed = true
        cancel?.()
      },
    }
  }

  const setup = {
    catalog: {
      register: (definition: ConnectorDefinition<unknown, unknown>) => {
        registerConnector(definition)
        return () => {}
      },
      get: (id: string) => connectorMap.get(id),
      tool: (connectorId: string, toolName: string) => {
        const connector = connectorMap.get(connectorId)
        if (connector === undefined) return undefined
        const tool = connector.tools.find((item) => item.name === toolName)
        if (tool === undefined) return undefined
        return {
          connector,
          tool: {
            ...tool,
            permission:
              typeof tool.permission === "object"
                ? {
                    bot: tool.permission.byTargetKind?.bot ?? tool.permission.default,
                    workspace: tool.permission.byTargetKind?.workspace ?? tool.permission.default,
                  }
                : tool.permission,
            files: tool.requires?.includes("files.write")
              ? "write"
              : tool.requires?.includes("files.read")
                ? "read"
                : undefined,
            readOnly: tool.requires === undefined ? undefined : undefined,
          },
          schema: tool.parameters === undefined ? tool.inputSchema : undefined,
        }
      },
    },
    environment,
    connectionStore,
    connectionTokens: {
      accessToken: async (id: string, request?: { refresh?: boolean }) => {
        const record = connections.find((item) => item.id === id)
        if (record === undefined) throw new Error("no connection")
        return oauthToken(record, request?.refresh === true)
      },
    },
    senders: requireSenderLibrary(),
    senderPolicies,
    clock: clocks,
    ledger,
    broker,
    panel,
    settings: settingsStore,
    readiness,
    permissions: {
      set: async (
        subject: { readonly id: string },
        change: { connectorId: string; tool: string; permission: string; connectionId?: string },
      ) => {
        permissions.set(
          `${subject.id}\u0000${change.connectorId}\u0000${change.tool}\u0000${change.connectionId ?? "*"}`,
          change,
        )
      },
    },
    eventStore,
    poller,
    log,
    open: openConnection,
    connect: panel.connectCredential,
    signIn: panel,
    attempt: panel.connectCredential,
    stopStatus: () => {},
    stopRemovals: () => {},
    managed: {
      detail: (id: string) => {
        const attempt = managedAttempts.get(id)
        if (attempt === undefined) throw new Error(`no managed attempt ${id}`)
        return {
          live: attempt.live,
          step: attempt.step,
          ...(attempt.problem === undefined ? {} : { problem: attempt.problem }),
          attempt: { state: attempt.state ?? { kind: "pending" } },
        }
      },
    },
    managedStatus: {},
    fetches: [] as unknown[],
    async sync() {
      await syncSenders()
    },
  }
  return { ...setup, connector: connectorDefs[0] }
}

export type ConnectionsSetup = ReturnType<typeof connectionsSetup>

export function connectedView(result: {
  readonly connected: boolean
  readonly view?: unknown
  readonly reason?: { en: string }
}): ConnectionView {
  if (!result.connected) throw new Error(`not connected: ${result.reason?.en ?? "unknown"}`)
  return result.view as ConnectionView
}

export function oauthConnection(
  tokens: { accessToken(id: string, request?: { refresh?: boolean }): Promise<string> },
  record: FakeConnectionRecord,
  store: { setStatus(id: string, status: FakeConnectionRecord["status"], reason?: string): void },
): ConnectorConnection<OAuthAccess> {
  return {
    info: {
      id: record.id,
      provider: record.provider,
      method: record.method,
      services: record.services,
      label: record.label,
      account: record.account,
      status: record.status,
      createdAt: record.createdAt,
      authorizedAt: record.authorizedAt,
    },
    access: {
      token: (request) => tokens.accessToken(record.id, request),
      reject: async (reason) => store.setStatus(record.id, "needs-reauth", reason.en),
    },
  }
}

export function actionViews(setup: ConnectionsSetup, botId: string) {
  return setup.ledger.list(botId).map((action) => {
    const connector = setup.catalog.get(action.connectorId)
    const preview = {
      ...action.preview,
      fields: action.preview.fields.map((field) => ({
        label: field.label,
        value:
          [...field.value].length > 300
            ? `${[...field.value].slice(0, 299).join("")}…`
            : field.value,
      })),
    }
    return {
      id: action.id,
      botId: action.botId,
      connector: {
        id: action.connectorId,
        ...(connector === undefined ? {} : { name: connector.name.en }),
      },
      tool: action.tool,
      toolName: `${action.connectorId}_${action.tool}`,
      args: action.args,
      preview,
      createdAt: action.createdAt,
      expiresAt: action.expiresAt,
      status: action.status,
    }
  })
}

export type { MailRuntime, SenderRuleChange, SenderUnknown }
