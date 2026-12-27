import { randomUUID } from "node:crypto"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { DatabaseSync } from "node:sqlite"

export const TOKEN = `cfut_${"t".repeat(40)}`
export const TOKEN_ID = "a".repeat(32)
export const ACCOUNT_ID = "b".repeat(32)
export const ACCOUNT_NAME = "Example Account"
export const ZONE_ID = "c".repeat(32)
export const ZONE_NAME = "example.com"
export const WORKER_NAME = "my-worker"
export const PAGES_PROJECT = "my-site"
export const R2_BUCKET = "my-bucket"
export const KV_NAMESPACE_ID = "d".repeat(32)
export const D1_DATABASE_ID = "e5e5e5e5-5555-4555-8555-555555555555"

export const PERMISSIONS = [
  "Account Settings Read",
  "Workers Scripts Edit",
  "Cloudflare Pages Edit",
  "Workers KV Storage Edit",
  "D1 Edit",
  "Workers R2 Storage Edit",
  "Zone Read",
  "Zone Settings Read",
  "DNS Edit",
  "Cache Purge",
] as const

export interface FakeCloudflareAccount {
  readonly id: string
  name: string
  type: string
}

export interface FakeCloudflareZone {
  readonly id: string
  name: string
  status: string
  account: { id: string; name: string }
  plan?: { id: string; name: string }
  name_servers?: string[]
  type?: string
  created_on?: string
  modified_on?: string
  activated_on?: string | null
  paused?: boolean
  development_mode?: number
}

export interface FakeCloudflareSetting {
  readonly id: string
  value?: unknown
  enabled?: boolean
  editable: boolean
  modified_on?: string
}

export interface FakeCloudflareDnsRecord {
  readonly id: string
  zone_id: string
  name: string
  type: string
  content: string
  ttl: number
  proxied: boolean
  proxiable: boolean
  priority: number | null
  comment: string | null
  tags: string[]
  created_on: string
  modified_on: string
  data?: unknown
  meta?: unknown
}

export interface FakeCloudflareWorkerVersion {
  readonly id: string
  readonly number: number
  readonly created_on: string
  annotations?: Record<string, string>
  compatibility_date?: string
  compatibility_flags?: string[]
  limits?: Record<string, number>
  bindings?: Record<string, unknown>[]
  urls?: string[]
  main_module?: string
  source?: string
}

export interface FakeCloudflareWorkerDeployment {
  readonly id: string
  readonly created_on: string
  source?: string
  strategy?: string
  versions: { version_id: string; percentage: number }[]
  annotations?: Record<string, string>
  author_email?: string
}

export interface FakeCloudflareWorker {
  readonly id: string
  readonly name: string
  readonly created_on: string
  updated_on: string
  deployed_on?: string
  logpush?: boolean
  observability?: unknown
  tags?: string[]
  tail_consumers?: unknown[]
  subdomain?: {
    enabled?: boolean
    url?: string
    previews_enabled?: boolean
    preview_url_suffix?: string
  }
  references?: unknown
  versions: FakeCloudflareWorkerVersion[]
  deployments: FakeCloudflareWorkerDeployment[]
}

export interface FakeCloudflarePagesDeployment {
  readonly id: string
  readonly short_id?: string
  readonly created_on: string
  modified_on?: string
  environment: string
  url: string
  aliases?: string[]
  latest_stage: {
    name?: string
    status?: string
    started_on?: string | null
    ended_on?: string | null
  }
  stages?: {
    name?: string
    status?: string
    started_on?: string | null
    ended_on?: string | null
  }[]
  deployment_trigger?: {
    type?: string
    metadata?: {
      branch?: string | null
      commit_hash?: string | null
      commit_message?: string | null
      commit_dirty?: boolean
    }
  }
  is_skipped?: boolean
  skip_reason?: string | null
  uses_functions?: boolean | null
  env_vars?: unknown
  build_config?: unknown
}

export interface FakeCloudflarePagesProject {
  readonly id: string
  readonly name: string
  subdomain: string
  production_branch: string
  domains: string[]
  created_on: string
  build_config?: {
    build_command?: string | null
    destination_dir?: string | null
    root_dir?: string | null
    build_caching?: boolean | null
  }
  uses_functions?: boolean | null
  framework?: string
  framework_version?: string
  env_vars?: unknown
  deployment_configs?: unknown
  deployments: Map<string, FakeCloudflarePagesDeployment>
  logs: Map<string, { line: string; ts: string }[]>
  canonical_deployment?: string
  latest_deployment?: string
}

export interface FakeCloudflareR2Object {
  readonly key: string
  data: Uint8Array
  contentType: string
  etag: string
  lastModified: string
  storageClass?: string
  customMetadata?: Record<string, unknown>
}

export interface FakeCloudflareR2Bucket {
  readonly name: string
  readonly creation_date: string
  jurisdiction: string
  location?: string
  storage_class?: string
  objects: Map<string, FakeCloudflareR2Object>
}

export interface FakeCloudflareKvKey {
  readonly name: string
  value: Uint8Array
  expiration?: number
  metadata?: unknown
}

export interface FakeCloudflareKvNamespace {
  readonly id: string
  title: string
  jurisdiction?: string
  mode?: string
  supports_url_encoding?: boolean
  keys: Map<string, FakeCloudflareKvKey>
}

export interface FakeCloudflareD1 {
  readonly uuid: string
  name: string
  file_size: number
  created_at: string
  jurisdiction?: string | null
  version?: string
  db: DatabaseSync
}

export interface FakeCloudflareToken {
  readonly id: string
  readonly value: string
  status: "active" | "expired" | "disabled"
  permissions: Set<string>
}

export interface SeenCloudflareRequest {
  readonly method: string
  readonly path: string
  readonly apiPath: string
  readonly query: Readonly<Record<string, string>>
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly body: Buffer
}

export interface FakeCloudflareFailure {
  readonly status: number
  readonly errors?: readonly { code: number; message: string }[]
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: string
}

const nowIso = () => new Date().toISOString()
let serial = 0
const hexId = () => (++serial).toString(16).padStart(32, "0")
const uuid = () => randomUUID()
const jsonHeaders = { "content-type": "application/json" }

const queryOf = (url: URL) => Object.fromEntries(url.searchParams.entries())

function numberQuery(value: string | undefined, fallback: number): number {
  const parsed = value === undefined ? NaN : Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback
}

function lowerHeaders(request: IncomingMessage): Record<string, string | string[] | undefined> {
  const result: Record<string, string | string[] | undefined> = {}
  for (const [key, value] of Object.entries(request.headers)) result[key.toLowerCase()] = value
  return result
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of request)
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks)
}

function sendJson(
  response: ServerResponse,
  status: number,
  value: unknown,
  extra: Record<string, string> = {},
): void {
  response.writeHead(status, { ...jsonHeaders, ...extra })
  response.end(JSON.stringify(value))
}

function sendRaw(
  response: ServerResponse,
  status: number,
  value: Uint8Array,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, headers)
  response.end(Buffer.from(value))
}

function ok(response: ServerResponse, result: unknown, info?: unknown): void {
  sendJson(response, 200, {
    success: true,
    errors: [],
    messages: [],
    result,
    ...(info === undefined ? {} : { result_info: info }),
  })
}

function failure(
  response: ServerResponse,
  status: number,
  errors: readonly { code: number; message: string }[],
  headers: Record<string, string> = {},
): void {
  sendJson(response, status, { success: false, errors, messages: [], result: null }, headers)
}

function notFound(response: ServerResponse): void {
  failure(response, 404, [{ code: 7003, message: "No route for the URI" }])
}

function forbidden(response: ServerResponse): void {
  failure(response, 403, [{ code: 10000, message: "Authentication error" }])
}

function pageOf<T>(items: readonly T[], page: number, perPage: number) {
  const start = (page - 1) * perPage
  const slice = items.slice(start, start + perPage)
  return {
    slice,
    info: {
      page,
      per_page: perPage,
      count: slice.length,
      total_count: items.length,
      total_pages: Math.ceil(items.length / perPage),
    },
  }
}

function decodeKey(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new Error("the object key is not valid percent-encoding")
  }
}

function statementsOf(sql: string): string[] {
  const statements: string[] = []
  let current = ""
  let quote: string | null = null
  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index]
    if (quote !== null) {
      current += character
      if (character === quote) {
        if (sql[index + 1] === quote) {
          current += sql[index + 1]
          index += 1
        } else {
          quote = null
        }
      }
      continue
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character
      current += character
      continue
    }
    if (character === ";") {
      if (current.trim() !== "") statements.push(current.trim())
      current = ""
      continue
    }
    current += character
  }
  if (current.trim() !== "") statements.push(current.trim())
  return statements
}

function isQuerySql(sql: string): boolean {
  return /^(select|with|pragma|explain|values)\b/i.test(sql.trim())
}

function etagOf(data: Uint8Array): string {
  let hash = 0
  for (const byte of data) hash = (hash * 33 + byte) >>> 0
  return `"${hash.toString(16).padStart(8, "0")}"`
}

export async function createFakeCloudflare(
  options: { readonly token?: string; readonly tokenId?: string } = {},
) {
  const accounts = new Map<string, FakeCloudflareAccount>()
  const zones = new Map<string, FakeCloudflareZone>()
  const settings = new Map<string, Map<string, FakeCloudflareSetting>>()
  const dns = new Map<string, FakeCloudflareDnsRecord>()
  const workers = new Map<string, FakeCloudflareWorker>()
  const pages = new Map<string, FakeCloudflarePagesProject>()
  const r2 = new Map<string, FakeCloudflareR2Bucket>()
  const kv = new Map<string, FakeCloudflareKvNamespace>()
  const d1 = new Map<string, FakeCloudflareD1>()
  const tokens = new Map<string, FakeCloudflareToken>()
  const calls: SeenCloudflareRequest[] = []
  const injections = new Map<string, FakeCloudflareFailure>()
  const purges: { zone: string; body: unknown }[] = []
  const permissionSet = new Set<string>(PERMISSIONS)

  const tokenValue = options.token ?? TOKEN
  const tokenId = options.tokenId ?? TOKEN_ID
  tokens.set(tokenValue, {
    id: tokenId,
    value: tokenValue,
    status: "active",
    permissions: permissionSet,
  })

  const addAccount = (account: FakeCloudflareAccount) => {
    accounts.set(account.id, account)
    return account
  }

  const addZone = (zone: FakeCloudflareZone) => {
    zones.set(zone.id, zone)
    return zone
  }

  const addSetting = (zoneId: string, setting: FakeCloudflareSetting) => {
    const table = settings.get(zoneId) ?? new Map<string, FakeCloudflareSetting>()
    table.set(setting.id, setting)
    settings.set(zoneId, table)
    return setting
  }

  const addDns = (record: FakeCloudflareDnsRecord) => {
    dns.set(record.id, record)
    return record
  }

  const addWorker = (worker: FakeCloudflareWorker) => {
    workers.set(worker.name, worker)
    return worker
  }

  const addPages = (project: FakeCloudflarePagesProject) => {
    pages.set(project.name, project)
    return project
  }

  const addBucket = (bucket: FakeCloudflareR2Bucket) => {
    r2.set(bucket.name, bucket)
    return bucket
  }

  const addKv = (namespace: FakeCloudflareKvNamespace) => {
    kv.set(namespace.id, namespace)
    return namespace
  }

  const addD1 = (database: FakeCloudflareD1) => {
    d1.set(database.uuid, database)
    return database
  }

  const account = addAccount({ id: ACCOUNT_ID, name: ACCOUNT_NAME, type: "standard" })
  const zone = addZone({
    id: ZONE_ID,
    name: ZONE_NAME,
    status: "active",
    account: { id: account.id, name: account.name },
    plan: { id: "free", name: "Free" },
    name_servers: ["ns1.example.com", "ns2.example.com"],
    type: "full",
    created_on: "2024-01-01T00:00:00Z",
    modified_on: "2024-01-02T00:00:00Z",
    activated_on: "2024-01-01T00:00:00Z",
    paused: false,
    development_mode: 0,
  })
  addSetting(zone.id, {
    id: "ssl",
    value: "full",
    editable: true,
    modified_on: "2024-01-02T00:00:00Z",
  })
  addSetting(zone.id, {
    id: "always_use_https",
    value: "on",
    editable: true,
    modified_on: "2024-01-02T00:00:00Z",
  })
  addDns({
    id: hexId(),
    zone_id: zone.id,
    name: `www.${ZONE_NAME}`,
    type: "A",
    content: "192.0.2.10",
    ttl: 1,
    proxied: false,
    proxiable: true,
    priority: null,
    comment: "web",
    tags: ["web"],
    created_on: "2024-01-01T00:00:00Z",
    modified_on: "2024-01-02T00:00:00Z",
  })
  addDns({
    id: hexId(),
    zone_id: zone.id,
    name: ZONE_NAME,
    type: "TXT",
    content: "v=spf1 -all",
    ttl: 300,
    proxied: false,
    proxiable: false,
    priority: null,
    comment: null,
    tags: [],
    created_on: "2024-01-01T00:00:00Z",
    modified_on: "2024-01-02T00:00:00Z",
  })

  const workerVersionId = uuid()
  addWorker({
    id: hexId(),
    name: WORKER_NAME,
    created_on: "2024-01-01T00:00:00Z",
    updated_on: "2024-01-02T00:00:00Z",
    deployed_on: "2024-01-02T00:00:00Z",
    logpush: false,
    observability: { enabled: true, logs: { enabled: true } },
    tags: ["test"],
    tail_consumers: [],
    subdomain: { enabled: true, url: `${WORKER_NAME}.example.workers.dev`, previews_enabled: true },
    references: { kv_namespaces: [] },
    versions: [
      {
        id: workerVersionId,
        number: 1,
        created_on: "2024-01-02T00:00:00Z",
        annotations: { "workers/message": "Initial version" },
        compatibility_date: "2025-01-01",
        compatibility_flags: ["nodejs_compat"],
        limits: { cpu_ms: 50 },
        bindings: [{ name: "KV", type: "kv_namespace", namespace_id: KV_NAMESPACE_ID }],
        urls: [`https://${WORKER_NAME}.example.workers.dev`],
        main_module: "index.js",
        source: "api",
      },
    ],
    deployments: [
      {
        id: uuid(),
        created_on: "2024-01-02T00:00:00Z",
        source: "api",
        strategy: "percentage",
        versions: [{ version_id: workerVersionId, percentage: 100 }],
        annotations: { "workers/message": "Initial version", "workers/triggered_by": "upload" },
        author_email: "owner@example.com",
      },
    ],
  })

  const pagesDeploymentId = uuid()
  const pagesProject: FakeCloudflarePagesProject = {
    id: hexId(),
    name: PAGES_PROJECT,
    subdomain: `${PAGES_PROJECT}.pages.dev`,
    production_branch: "main",
    domains: [`${PAGES_PROJECT}.pages.dev`],
    created_on: "2024-01-01T00:00:00Z",
    build_config: {
      build_command: "npm run build",
      destination_dir: "dist",
      root_dir: "/",
      build_caching: true,
    },
    uses_functions: false,
    framework: "vite",
    framework_version: "5",
    deployments: new Map(),
    logs: new Map(),
    canonical_deployment: pagesDeploymentId,
    latest_deployment: pagesDeploymentId,
  }
  pagesProject.deployments.set(pagesDeploymentId, {
    id: pagesDeploymentId,
    env_vars: { SECRET: { value: "hidden-env-secret" } },
    build_config: { web_analytics_token: "hidden-analytics-token" },
    short_id: "abc12345",
    created_on: "2024-01-02T00:00:00Z",
    modified_on: "2024-01-02T00:01:00Z",
    environment: "production",
    url: `https://${PAGES_PROJECT}.pages.dev`,
    aliases: [`https://${PAGES_PROJECT}.pages.dev`],
    latest_stage: {
      name: "deploy",
      status: "success",
      started_on: "2024-01-02T00:00:00Z",
      ended_on: "2024-01-02T00:01:00Z",
    },
    stages: [
      { name: "build", status: "success" },
      { name: "deploy", status: "success" },
    ],
    deployment_trigger: {
      type: "push",
      metadata: {
        branch: "main",
        commit_hash: "abc123",
        commit_message: "Initial commit",
        commit_dirty: false,
      },
    },
    is_skipped: false,
    skip_reason: null,
    uses_functions: false,
  })
  pagesProject.logs.set(pagesDeploymentId, [
    { line: "Cloning repository...", ts: "2024-01-02T00:00:00Z" },
    { line: "Finished", ts: "2024-01-02T00:01:00Z" },
  ])
  addPages(pagesProject)

  const pagesPreviewId = uuid()
  pagesProject.deployments.set(pagesPreviewId, {
    id: pagesPreviewId,
    short_id: "def67890",
    created_on: "2024-01-03T00:00:00Z",
    modified_on: "2024-01-03T00:01:00Z",
    environment: "preview",
    url: `https://abc.${PAGES_PROJECT}.pages.dev`,
    aliases: [],
    latest_stage: {
      name: "deploy",
      status: "success",
      started_on: "2024-01-03T00:00:00Z",
      ended_on: "2024-01-03T00:01:00Z",
    },
    stages: [{ name: "deploy", status: "success" }],
    deployment_trigger: {
      type: "push",
      metadata: {
        branch: "feat/demo",
        commit_hash: "def456",
        commit_message: "Demo change",
        commit_dirty: false,
      },
    },
    is_skipped: false,
    skip_reason: null,
    uses_functions: false,
  })
  pagesProject.logs.set(pagesPreviewId, [{ line: "Preview build", ts: "2024-01-03T00:00:00Z" }])

  const objectData = new TextEncoder().encode("hello from R2")
  addBucket({
    name: R2_BUCKET,
    creation_date: "2024-01-01T00:00:00Z",
    jurisdiction: "default",
    location: "wnam",
    storage_class: "Standard",
    objects: new Map([
      [
        "logs/hello.txt",
        {
          key: "logs/hello.txt",
          data: objectData,
          contentType: "text/plain",
          etag: etagOf(objectData),
          lastModified: "2024-01-02T00:00:00Z",
          storageClass: "Standard",
        },
      ],
    ]),
  })
  addBucket({
    name: "eu-bucket",
    creation_date: "2024-01-01T00:00:00Z",
    jurisdiction: "eu",
    location: "eeur",
    storage_class: "Standard",
    objects: new Map(),
  })

  const kvNamespace = addKv({
    id: KV_NAMESPACE_ID,
    title: "example",
    supports_url_encoding: false,
    keys: new Map([
      [
        "greeting",
        {
          name: "greeting",
          value: new TextEncoder().encode("hello"),
          expiration: 1_900_000_000,
          metadata: { source: "test" },
        },
      ],
      [
        "config/app.json",
        { name: "config/app.json", value: new TextEncoder().encode('{"debug":true}') },
      ],
    ]),
  })
  void kvNamespace

  const database = new DatabaseSync(":memory:")
  database.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)")
  database.exec("INSERT INTO notes (body) VALUES ('first note')")
  addD1({
    uuid: D1_DATABASE_ID,
    name: "my-database",
    file_size: 4096,
    created_at: "2024-01-01T00:00:00Z",
    jurisdiction: "eu",
    version: "production",
    db: database,
  })

  let server: Server | undefined
  let base = ""

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const method = request.method ?? "GET"
    const url = new URL(request.url ?? "/", "http://fake")
    const body = await bodyOf(request)
    const headers = lowerHeaders(request)
    const apiPath = url.pathname
    calls.push({
      method,
      path: `${url.pathname}${url.search}`,
      apiPath,
      query: queryOf(url),
      headers,
      body,
    })

    const injected = injections.get(apiPath)
    if (injected !== undefined) {
      if (injected.body !== undefined) {
        response.writeHead(injected.status, { ...jsonHeaders, ...(injected.headers ?? {}) })
        response.end(injected.body)
      } else {
        failure(
          response,
          injected.status,
          injected.errors ?? [{ code: 1000, message: "Injected failure" }],
          {
            ...(injected.headers ?? {}),
          },
        )
      }
      return
    }

    const authorization = headers.authorization
    const value =
      typeof authorization === "string" && authorization.startsWith("Bearer ")
        ? authorization.slice(7)
        : ""
    const token = tokens.get(value)
    if (token === undefined) {
      failure(response, 401, [{ code: 1000, message: "Invalid API Token" }])
      return
    }
    if (apiPath === "/user/tokens/verify" && method === "GET") {
      ok(response, {
        id: token.id,
        status: token.status,
        expires_on: "2030-01-01T00:00:00Z",
        not_before: "2024-01-01T00:00:00Z",
      })
      return
    }
    if (token.status !== "active") {
      failure(response, 401, [{ code: 1000, message: "Invalid API Token" }])
      return
    }
    const need = (permission: string): boolean => {
      if (token.permissions.has(permission)) return true
      forbidden(response)
      return false
    }

    if (apiPath === "/accounts" && method === "GET") {
      if (!need("Account Settings Read")) return
      const name = url.searchParams.get("name")
      const items = [...accounts.values()].filter(
        (item) => name === null || item.name.toLowerCase().includes(name.toLowerCase()),
      )
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "20")
      const result = pageOf(items, page, perPage)
      ok(response, result.slice, result.info)
      return
    }

    if (apiPath === "/zones" && method === "GET") {
      if (!need("Zone Read")) return
      const accountId = url.searchParams.get("account.id")
      const name = url.searchParams.get("name")
      const status = url.searchParams.get("status")
      const items = [...zones.values()].filter(
        (item) =>
          (accountId === null || item.account.id === accountId) &&
          (name === null || item.name.toLowerCase() === name.toLowerCase()) &&
          (status === null || item.status === status),
      )
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "20")
      const result = pageOf(items, page, perPage)
      ok(response, result.slice, result.info)
      return
    }

    const zoneMatch = /^\/zones\/([^/]+)$/.exec(apiPath)
    if (zoneMatch !== null && method === "GET") {
      if (!need("Zone Read")) return
      const found = zones.get(zoneMatch[1] ?? "")
      if (found === undefined) {
        notFound(response)
        return
      }
      ok(response, found)
      return
    }

    const settingMatch = /^\/zones\/([^/]+)\/settings\/([^/]+)$/.exec(apiPath)
    if (settingMatch !== null && method === "GET") {
      if (!need("Zone Settings Read")) return
      const found = settings.get(settingMatch[1] ?? "")?.get(settingMatch[2] ?? "")
      if (found === undefined) {
        failure(response, 404, [{ code: 1000, message: "setting not found" }])
        return
      }
      ok(response, found)
      return
    }

    if (/^\/zones\/[^/]+\/purge_cache$/.test(apiPath) && method === "POST") {
      if (!need("Cache Purge")) return
      const zoneId = apiPath.split("/")[2] ?? ""
      if (!zones.has(zoneId)) {
        notFound(response)
        return
      }
      const parsed = (() => {
        try {
          return JSON.parse(body.toString())
        } catch {
          return undefined
        }
      })() as Record<string, unknown> | undefined
      const fields = ["files", "tags", "hosts", "prefixes", "purge_everything"].filter(
        (key) => parsed?.[key] !== undefined,
      )
      if (fields.length !== 1) {
        failure(response, 400, [
          { code: 1092, message: "The purge body must contain exactly one target" },
        ])
        return
      }
      purges.push({ zone: zoneId, body: parsed })
      ok(response, { id: zoneId })
      return
    }

    const dnsListMatch = /^\/zones\/([^/]+)\/dns_records$/.exec(apiPath)
    if (dnsListMatch !== null && method === "GET") {
      if (!need("DNS Edit")) return
      const zoneId = dnsListMatch[1] ?? ""
      const type = url.searchParams.get("type")
      const name = url.searchParams.get("name")
      const content = url.searchParams.get("content")
      const proxied = url.searchParams.get("proxied")
      const comment = url.searchParams.get("comment")
      const items = [...dns.values()]
        .filter((item) => item.zone_id === zoneId)
        .filter(
          (item) =>
            (type === null || item.type === type) &&
            (name === null || item.name.toLowerCase() === name.toLowerCase()) &&
            (content === null || item.content === content) &&
            (proxied === null || String(item.proxied) === proxied) &&
            (comment === null || item.comment === comment),
        )
      const order = url.searchParams.get("order") ?? "name"
      const direction = url.searchParams.get("direction") === "desc" ? -1 : 1
      items.sort((left, right) => {
        const a = String((left as unknown as Record<string, unknown>)[order] ?? "")
        const b = String((right as unknown as Record<string, unknown>)[order] ?? "")
        return a.localeCompare(b) * direction
      })
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "20")
      const result = pageOf(items, page, perPage)
      ok(response, result.slice, result.info)
      return
    }
    if (dnsListMatch !== null && method === "POST") {
      if (!need("DNS Edit")) return
      const zoneId = dnsListMatch[1] ?? ""
      if (!zones.has(zoneId)) {
        notFound(response)
        return
      }
      const parsed = JSON.parse(body.toString()) as Record<string, unknown>
      const record: FakeCloudflareDnsRecord = {
        id: hexId(),
        zone_id: zoneId,
        name: String(parsed.name ?? ""),
        type: String(parsed.type ?? "A"),
        content: String(parsed.content ?? ""),
        ttl: typeof parsed.ttl === "number" ? parsed.ttl : 1,
        proxied: parsed.proxied === true,
        proxiable: parsed.type !== "TXT",
        priority: typeof parsed.priority === "number" ? parsed.priority : null,
        comment: typeof parsed.comment === "string" ? parsed.comment : null,
        tags: Array.isArray(parsed.tags) ? parsed.tags.map(String) : [],
        created_on: nowIso(),
        modified_on: nowIso(),
      }
      addDns(record)
      ok(response, record)
      return
    }
    const dnsOneMatch = /^\/zones\/([^/]+)\/dns_records\/([^/]+)$/.exec(apiPath)
    if (dnsOneMatch !== null) {
      if (!need("DNS Edit")) return
      const zoneId = dnsOneMatch[1] ?? ""
      const recordId = dnsOneMatch[2] ?? ""
      const found = dns.get(recordId)
      if (found === undefined || found.zone_id !== zoneId) {
        failure(response, 404, [{ code: 81044, message: "Record does not exist" }])
        return
      }
      if (method === "GET") {
        ok(response, found)
        return
      }
      if (method === "PATCH") {
        const parsed = JSON.parse(body.toString()) as Record<string, unknown>
        const next: FakeCloudflareDnsRecord = {
          ...found,
          ...(parsed.name === undefined ? {} : { name: String(parsed.name) }),
          ...(parsed.type === undefined ? {} : { type: String(parsed.type) }),
          ...(parsed.content === undefined ? {} : { content: String(parsed.content) }),
          ...(parsed.ttl === undefined ? {} : { ttl: Number(parsed.ttl) }),
          ...(parsed.proxied === undefined ? {} : { proxied: Boolean(parsed.proxied) }),
          ...(parsed.priority === undefined
            ? {}
            : { priority: typeof parsed.priority === "number" ? parsed.priority : null }),
          ...(parsed.comment === undefined
            ? {}
            : { comment: typeof parsed.comment === "string" ? parsed.comment : null }),
          ...(Array.isArray(parsed.tags) ? { tags: parsed.tags.map(String) } : {}),
          modified_on: nowIso(),
        }
        dns.set(recordId, next)
        ok(response, next)
        return
      }
      if (method === "DELETE") {
        dns.delete(recordId)
        ok(response, { id: recordId })
        return
      }
    }

    const workerMatch = /^\/accounts\/([^/]+)\/workers\/workers$/.exec(apiPath)
    if (workerMatch !== null && method === "GET") {
      if (!need("Workers Scripts Edit")) return
      const accountId = workerMatch[1] ?? ""
      if (!accounts.has(accountId)) {
        notFound(response)
        return
      }
      const items = [...workers.values()]
      const order = url.searchParams.get("order_by") ?? "deployed_on"
      const direction = url.searchParams.get("order") === "asc" ? 1 : -1
      items.sort((left, right) => {
        const a = String((left as unknown as Record<string, unknown>)[order] ?? "")
        const b = String((right as unknown as Record<string, unknown>)[order] ?? "")
        return a.localeCompare(b) * direction
      })
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "20")
      const result = pageOf(items, page, perPage)
      ok(
        response,
        result.slice.map((worker) => ({
          id: worker.id,
          name: worker.name,
          created_on: worker.created_on,
          updated_on: worker.updated_on,
          deployed_on: worker.deployed_on ?? null,
          logpush: worker.logpush ?? false,
          observability: worker.observability,
          tags: worker.tags ?? [],
          tail_consumers: worker.tail_consumers ?? [],
          subdomain: worker.subdomain,
          references: worker.references,
        })),
        result.info,
      )
      return
    }
    const workerOneMatch = /^\/accounts\/([^/]+)\/workers\/workers\/([^/]+)$/.exec(apiPath)
    if (workerOneMatch !== null && method === "GET") {
      if (!need("Workers Scripts Edit")) return
      const found = workers.get(workerOneMatch[2] ?? "")
      if (found === undefined) {
        notFound(response)
        return
      }
      ok(response, found)
      return
    }
    const workerVersionLatestMatch =
      /^\/accounts\/([^/]+)\/workers\/workers\/([^/]+)\/versions\/latest$/.exec(apiPath)
    if (workerVersionLatestMatch !== null && method === "GET") {
      if (!need("Workers Scripts Edit")) return
      const found = workers.get(workerVersionLatestMatch[2] ?? "")
      const latest = found?.versions.at(-1)
      if (found === undefined || latest === undefined) {
        failure(response, 404, [{ code: 10007, message: "The worker does not exist" }])
        return
      }
      ok(response, latest)
      return
    }
    const workerVersionMatch =
      /^\/accounts\/([^/]+)\/workers\/workers\/([^/]+)\/versions\/([^/]+)$/.exec(apiPath)
    if (workerVersionMatch !== null && method === "GET") {
      if (!need("Workers Scripts Edit")) return
      const found = workers.get(workerVersionMatch[2] ?? "")
      const id = workerVersionMatch[3] ?? ""
      const version = found?.versions.find((item) => item.id === id || id === "latest")
      if (found === undefined || version === undefined) {
        failure(response, 404, [{ code: 10007, message: "The worker version does not exist" }])
        return
      }
      ok(response, version)
      return
    }
    const workerVersionsMatch = /^\/accounts\/([^/]+)\/workers\/workers\/([^/]+)\/versions$/.exec(
      apiPath,
    )
    if (workerVersionsMatch !== null && method === "GET") {
      if (!need("Workers Scripts Edit")) return
      const found = workers.get(workerVersionsMatch[2] ?? "")
      if (found === undefined) {
        failure(response, 404, [{ code: 10007, message: "The worker does not exist" }])
        return
      }
      const items = [...found.versions].reverse()
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "20")
      const result = pageOf(items, page, perPage)
      ok(response, result.slice, result.info)
      return
    }
    const workerDeploymentsMatch =
      /^\/accounts\/([^/]+)\/workers\/scripts\/([^/]+)\/deployments$/.exec(apiPath)
    if (workerDeploymentsMatch !== null && method === "GET") {
      if (!need("Workers Scripts Edit")) return
      const found = workers.get(workerDeploymentsMatch[2] ?? "")
      if (found === undefined) {
        failure(response, 404, [{ code: 10007, message: "The worker does not exist" }])
        return
      }
      const since = url.searchParams.get("since")
      const until = url.searchParams.get("until")
      const items = found.deployments.filter(
        (item) =>
          (since === null || item.created_on >= since) &&
          (until === null || item.created_on <= until),
      )
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "20")
      const result = pageOf(items, page, perPage)
      ok(response, { deployments: result.slice }, result.info)
      return
    }
    if (workerDeploymentsMatch !== null && method === "POST") {
      if (!need("Workers Scripts Edit")) return
      const found = workers.get(workerDeploymentsMatch[2] ?? "")
      if (found === undefined) {
        failure(response, 404, [{ code: 10007, message: "The worker does not exist" }])
        return
      }
      const parsed = JSON.parse(body.toString()) as {
        strategy?: string
        versions?: { version_id?: string; percentage?: number }[]
        annotations?: Record<string, string>
      }
      const versions = parsed.versions ?? []
      const total = versions.reduce((sum, item) => sum + (item.percentage ?? 0), 0)
      if (
        parsed.strategy !== "percentage" ||
        versions.length === 0 ||
        total !== 100 ||
        versions.some((item) => !found.versions.some((version) => version.id === item.version_id))
      ) {
        failure(response, 400, [{ code: 10021, message: "Invalid deployment versions" }])
        return
      }
      const deployment: FakeCloudflareWorkerDeployment = {
        id: uuid(),
        created_on: nowIso(),
        source: "api",
        strategy: "percentage",
        versions: versions.map((item) => ({
          version_id: String(item.version_id),
          percentage: Number(item.percentage),
        })),
        ...(parsed.annotations === undefined ? {} : { annotations: parsed.annotations }),
        author_email: "owner@example.com",
      }
      found.deployments.unshift(deployment)
      found.deployed_on = deployment.created_on
      ok(response, deployment)
      return
    }

    const pagesProjectsMatch = /^\/accounts\/([^/]+)\/pages\/projects$/.exec(apiPath)
    if (pagesProjectsMatch !== null && method === "GET") {
      if (!need("Cloudflare Pages Edit")) return
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "10")
      const items = [...pages.values()].map(projectResponse)
      const result = pageOf(items, page, perPage)
      ok(response, result.slice, result.info)
      return
    }
    const pagesProjectMatch = /^\/accounts\/([^/]+)\/pages\/projects\/([^/]+)$/.exec(apiPath)
    if (pagesProjectMatch !== null && method === "GET") {
      if (!need("Cloudflare Pages Edit")) return
      const found = pages.get(pagesProjectMatch[2] ?? "")
      if (found === undefined) {
        failure(response, 404, [{ code: 8000009, message: "Project not found" }])
        return
      }
      ok(response, projectResponse(found))
      return
    }
    const pagesDeploymentsMatch =
      /^\/accounts\/([^/]+)\/pages\/projects\/([^/]+)\/deployments$/.exec(apiPath)
    if (pagesDeploymentsMatch !== null && method === "GET") {
      if (!need("Cloudflare Pages Edit")) return
      const found = pages.get(pagesDeploymentsMatch[2] ?? "")
      if (found === undefined) {
        failure(response, 404, [{ code: 8000009, message: "Project not found" }])
        return
      }
      const env = url.searchParams.get("env")
      const items = [...found.deployments.values()]
        .filter((item) => env === null || item.environment === env)
        .sort((left, right) => right.created_on.localeCompare(left.created_on))
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "20")
      const result = pageOf(items, page, perPage)
      ok(response, result.slice, result.info)
      return
    }
    const pagesDeploymentMatch =
      /^\/accounts\/([^/]+)\/pages\/projects\/([^/]+)\/deployments\/([^/]+)$/.exec(apiPath)
    if (pagesDeploymentMatch !== null && method === "GET") {
      if (!need("Cloudflare Pages Edit")) return
      const found = pages.get(pagesDeploymentMatch[2] ?? "")
      const deployment =
        pagesDeploymentMatch[3] === undefined
          ? undefined
          : found?.deployments.get(pagesDeploymentMatch[3])
      if (found === undefined || deployment === undefined) {
        failure(response, 404, [{ code: 8000009, message: "Deployment not found" }])
        return
      }
      ok(response, deployment)
      return
    }
    const pagesLogsMatch =
      /^\/accounts\/([^/]+)\/pages\/projects\/([^/]+)\/deployments\/([^/]+)\/history\/logs$/.exec(
        apiPath,
      )
    if (pagesLogsMatch !== null && method === "GET") {
      if (!need("Cloudflare Pages Edit")) return
      const found = pages.get(pagesLogsMatch[2] ?? "")
      const deployment =
        pagesLogsMatch[3] === undefined ? undefined : found?.deployments.get(pagesLogsMatch[3])
      if (found === undefined || deployment === undefined) {
        failure(response, 404, [{ code: 8000009, message: "Deployment not found" }])
        return
      }
      const data = found.logs.get(deployment.id) ?? []
      ok(response, { data, includes_container_logs: true, total: data.length })
      return
    }
    const pagesRetryMatch =
      /^\/accounts\/([^/]+)\/pages\/projects\/([^/]+)\/deployments\/([^/]+)\/retry$/.exec(apiPath)
    if (pagesRetryMatch !== null && method === "POST") {
      if (!need("Cloudflare Pages Edit")) return
      const found = pages.get(pagesRetryMatch[2] ?? "")
      const target =
        pagesRetryMatch[3] === undefined ? undefined : found?.deployments.get(pagesRetryMatch[3])
      if (found === undefined || target === undefined) {
        failure(response, 404, [{ code: 8000009, message: "Deployment not found" }])
        return
      }
      const next: FakeCloudflarePagesDeployment = {
        ...target,
        id: uuid(),
        created_on: nowIso(),
        modified_on: nowIso(),
        latest_stage: {
          name: "deploy",
          status: "success",
          started_on: nowIso(),
          ended_on: nowIso(),
        },
      }
      found.deployments.set(next.id, next)
      found.logs.set(next.id, [{ line: "Retried deployment", ts: nowIso() }])
      found.latest_deployment = next.id
      if (next.environment === "production") found.canonical_deployment = next.id
      ok(response, next)
      return
    }
    const pagesRollbackMatch =
      /^\/accounts\/([^/]+)\/pages\/projects\/([^/]+)\/deployments\/([^/]+)\/rollback$/.exec(
        apiPath,
      )
    if (pagesRollbackMatch !== null && method === "POST") {
      if (!need("Cloudflare Pages Edit")) return
      const found = pages.get(pagesRollbackMatch[2] ?? "")
      const target =
        pagesRollbackMatch[3] === undefined
          ? undefined
          : found?.deployments.get(pagesRollbackMatch[3])
      if (found === undefined || target === undefined) {
        failure(response, 404, [{ code: 8000009, message: "Deployment not found" }])
        return
      }
      if (target.environment !== "production" || target.latest_stage.status !== "success") {
        failure(response, 400, [
          { code: 8000010, message: "The deployment cannot be used for rollback" },
        ])
        return
      }
      found.canonical_deployment = target.id
      ok(response, target)
      return
    }

    const r2BucketsMatch = /^\/accounts\/([^/]+)\/r2\/buckets$/.exec(apiPath)
    if (r2BucketsMatch !== null && method === "GET") {
      if (!need("Workers R2 Storage Edit")) return
      const jurisdiction =
        url.searchParams.get("cf-r2-jurisdiction") ??
        String(headers["cf-r2-jurisdiction"] ?? "default")
      const nameContains = url.searchParams.get("name_contains")
      const startAfter = url.searchParams.get("start_after")
      const direction = url.searchParams.get("direction") === "desc" ? -1 : 1
      const items = [...r2.values()]
        .filter(
          (bucket) =>
            bucket.jurisdiction === jurisdiction &&
            (nameContains === null || bucket.name.includes(nameContains)) &&
            (startAfter === null || bucket.name > startAfter),
        )
        .sort((left, right) => left.name.localeCompare(right.name) * direction)
      const perPage = numberQuery(url.searchParams.get("per_page") ?? undefined, 20)
      const cursor = numberQuery(url.searchParams.get("cursor") ?? undefined, 0)
      const slice = items.slice(cursor, cursor + perPage)
      const next = cursor + slice.length < items.length ? String(cursor + slice.length) : undefined
      ok(
        response,
        { buckets: slice.map(bucketResponse) },
        {
          cursor: next,
          per_page: perPage,
          total_count: items.length,
        },
      )
      return
    }
    const r2ObjectsMatch = /^\/accounts\/([^/]+)\/r2\/buckets\/([^/]+)\/objects$/.exec(apiPath)
    if (r2ObjectsMatch !== null && method === "GET") {
      if (!need("Workers R2 Storage Edit")) return
      const bucket = r2.get(r2ObjectsMatch[2] ?? "")
      if (bucket === undefined) {
        failure(response, 404, [{ code: 10006, message: "Bucket not found" }])
        return
      }
      const jurisdiction = String(headers["cf-r2-jurisdiction"] ?? "default")
      if (bucket.jurisdiction !== jurisdiction) {
        failure(response, 404, [{ code: 10006, message: "Bucket not found" }])
        return
      }
      const prefix = url.searchParams.get("prefix") ?? ""
      const startAfter = url.searchParams.get("start_after")
      const direction = url.searchParams.get("direction") === "desc" ? -1 : 1
      const items = [...bucket.objects.values()]
        .filter((object) => object.key.startsWith(prefix))
        .filter((object) => startAfter === null || object.key > startAfter)
        .sort((left, right) => left.key.localeCompare(right.key) * direction)
      const perPage = numberQuery(url.searchParams.get("per_page") ?? undefined, 20)
      const cursor = numberQuery(url.searchParams.get("cursor") ?? undefined, 0)
      const slice = items.slice(cursor, cursor + perPage)
      const next = cursor + slice.length < items.length ? String(cursor + slice.length) : undefined
      ok(
        response,
        slice.map((object) => ({
          key: object.key,
          size: object.data.byteLength,
          etag: object.etag,
          last_modified: object.lastModified,
          storage_class: object.storageClass ?? "Standard",
          http_metadata: { contentType: object.contentType },
          custom_metadata: object.customMetadata ?? {},
        })),
        {
          cursor: next,
          is_truncated: next !== undefined,
          per_page: perPage,
        },
      )
      return
    }
    const r2ObjectMatch = /^\/accounts\/([^/]+)\/r2\/buckets\/([^/]+)\/objects\/(.*)$/.exec(apiPath)
    if (r2ObjectMatch !== null) {
      if (!need("Workers R2 Storage Edit")) return
      const bucket = r2.get(r2ObjectMatch[2] ?? "")
      if (bucket === undefined) {
        failure(response, 404, [{ code: 10006, message: "Bucket not found" }])
        return
      }
      const jurisdiction = String(headers["cf-r2-jurisdiction"] ?? "default")
      if (bucket.jurisdiction !== jurisdiction) {
        failure(response, 404, [{ code: 10006, message: "Bucket not found" }])
        return
      }
      let key: string
      try {
        key = decodeKey(r2ObjectMatch[3] ?? "")
      } catch {
        failure(response, 400, [{ code: 1000, message: "Invalid key" }])
        return
      }
      if (method === "GET") {
        const object = bucket.objects.get(key)
        if (object === undefined) {
          failure(response, 404, [{ code: 10007, message: "Object not found" }])
          return
        }
        sendRaw(response, 200, object.data, {
          "content-type": object.contentType,
          "content-length": String(object.data.byteLength),
          etag: object.etag,
          "last-modified": object.lastModified,
          "cf-r2-storage-class": object.storageClass ?? "Standard",
        })
        return
      }
      if (method === "PUT") {
        const data = new Uint8Array(body)
        const contentType = headers["content-type"]
        const object: FakeCloudflareR2Object = {
          key,
          data,
          contentType: typeof contentType === "string" ? contentType : "application/octet-stream",
          etag: etagOf(data),
          lastModified: nowIso(),
          storageClass: "Standard",
        }
        bucket.objects.set(key, object)
        ok(response, {
          etag: object.etag,
          key,
          size: String(data.byteLength),
          storage_class: object.storageClass,
          uploaded: object.lastModified,
          version: uuid(),
        })
        return
      }
      if (method === "DELETE") {
        bucket.objects.delete(key)
        ok(response, { key })
        return
      }
    }

    const kvNamespacesMatch = /^\/accounts\/([^/]+)\/storage\/kv\/namespaces$/.exec(apiPath)
    if (kvNamespacesMatch !== null && method === "GET") {
      if (!need("Workers KV Storage Edit")) return
      const order = url.searchParams.get("order") === "title" ? "title" : "id"
      const direction = url.searchParams.get("direction") === "desc" ? -1 : 1
      const items = [...kv.values()].sort((left, right) => {
        const a = String((left as unknown as Record<string, unknown>)[order] ?? "")
        const b = String((right as unknown as Record<string, unknown>)[order] ?? "")
        return a.localeCompare(b) * direction
      })
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "20")
      const result = pageOf(items, page, perPage)
      ok(
        response,
        result.slice.map((namespace) => ({
          id: namespace.id,
          title: namespace.title,
          jurisdiction: namespace.jurisdiction,
          mode: namespace.mode,
          supports_url_encoding: namespace.supports_url_encoding,
        })),
        result.info,
      )
      return
    }
    const kvKeysMatch = /^\/accounts\/([^/]+)\/storage\/kv\/namespaces\/([^/]+)\/keys$/.exec(
      apiPath,
    )
    if (kvKeysMatch !== null && method === "GET") {
      if (!need("Workers KV Storage Edit")) return
      const namespace = kv.get(kvKeysMatch[2] ?? "")
      if (namespace === undefined) {
        failure(response, 404, [{ code: 10013, message: "Namespace not found" }])
        return
      }
      const prefix = url.searchParams.get("prefix") ?? ""
      const limit = numberQuery(url.searchParams.get("limit") ?? undefined, 1000)
      const cursor = numberQuery(url.searchParams.get("cursor") ?? undefined, 0)
      const items = [...namespace.keys.values()]
        .filter((key) => key.name.startsWith(prefix))
        .sort((left, right) => left.name.localeCompare(right.name))
      const slice = items.slice(cursor, cursor + limit)
      const next = cursor + slice.length < items.length ? String(cursor + slice.length) : undefined
      ok(
        response,
        slice.map((key) => ({
          name: key.name,
          ...(key.expiration === undefined ? {} : { expiration: key.expiration }),
          ...(key.metadata === undefined ? {} : { metadata: key.metadata }),
        })),
        { count: slice.length, ...(next === undefined ? {} : { cursor: next }) },
      )
      return
    }
    const kvValueMatch =
      /^\/accounts\/([^/]+)\/storage\/kv\/namespaces\/([^/]+)\/values\/(.*)$/.exec(apiPath)
    if (kvValueMatch !== null) {
      if (!need("Workers KV Storage Edit")) return
      const namespace = kv.get(kvValueMatch[2] ?? "")
      if (namespace === undefined) {
        failure(response, 404, [{ code: 10013, message: "Namespace not found" }])
        return
      }
      let key: string
      try {
        key = decodeKey(kvValueMatch[3] ?? "")
      } catch {
        failure(response, 400, [{ code: 1000, message: "Invalid key" }])
        return
      }
      if (method === "GET") {
        const stored = namespace.keys.get(key)
        if (stored === undefined) {
          failure(response, 404, [{ code: 10009, message: "Key not found" }])
          return
        }
        sendRaw(response, 200, stored.value, {
          "content-type": "application/octet-stream",
          ...(stored.expiration === undefined ? {} : { expiration: String(stored.expiration) }),
        })
        return
      }
      if (method === "PUT") {
        const expiration = url.searchParams.get("expiration")
        const expirationTtl = url.searchParams.get("expiration_ttl")
        const stored: FakeCloudflareKvKey = {
          name: key,
          value: new Uint8Array(body),
          ...(expiration === null ? {} : { expiration: Number(expiration) }),
          ...(expirationTtl === null
            ? {}
            : { expiration: Math.floor(Date.now() / 1000) + Number(expirationTtl) }),
        }
        namespace.keys.set(key, stored)
        ok(response, null)
        return
      }
      if (method === "DELETE") {
        namespace.keys.delete(key)
        ok(response, null)
        return
      }
    }

    const d1ListMatch = /^\/accounts\/([^/]+)\/d1\/database$/.exec(apiPath)
    if (d1ListMatch !== null && method === "GET") {
      if (!need("D1 Edit")) return
      const name = url.searchParams.get("name")
      const items = [...d1.values()]
        .filter((database) => name === null || database.name.includes(name))
        .map((database) => ({
          uuid: database.uuid,
          name: database.name,
          file_size: database.file_size,
          created_at: database.created_at,
          jurisdiction: database.jurisdiction ?? null,
          version: database.version,
        }))
      const page = Number(url.searchParams.get("page") ?? "1")
      const perPage = Number(url.searchParams.get("per_page") ?? "1000")
      const result = pageOf(items, page, perPage)
      ok(response, result.slice, result.info)
      return
    }
    const d1OneMatch = /^\/accounts\/([^/]+)\/d1\/database\/([^/]+)$/.exec(apiPath)
    if (d1OneMatch !== null && method === "GET") {
      if (!need("D1 Edit")) return
      const found = d1.get(d1OneMatch[2] ?? "")
      if (found === undefined) {
        failure(response, 404, [{ code: 7404, message: "Database not found" }])
        return
      }
      ok(response, {
        uuid: found.uuid,
        name: found.name,
        file_size: found.file_size,
        created_at: found.created_at,
        jurisdiction: found.jurisdiction ?? null,
        version: found.version,
      })
      return
    }
    const d1QueryMatch = /^\/accounts\/([^/]+)\/d1\/database\/([^/]+)\/query$/.exec(apiPath)
    if (d1QueryMatch !== null && method === "POST") {
      if (!need("D1 Edit")) return
      const found = d1.get(d1QueryMatch[2] ?? "")
      if (found === undefined) {
        failure(response, 404, [{ code: 7404, message: "Database not found" }])
        return
      }
      const parsed = JSON.parse(body.toString()) as { sql?: string; params?: string[] }
      const sql = parsed.sql ?? ""
      const params = parsed.params ?? []
      try {
        const results = statementsOf(sql).map((statement) => {
          if (isQuerySql(statement)) {
            const rows = found.db.prepare(statement).all(...params)
            return {
              results: rows,
              success: true,
              meta: { duration: 1, changes: 0, rows_read: rows.length, rows_written: 0 },
            }
          }
          const info = found.db.prepare(statement).run(...params)
          return {
            results: [],
            success: true,
            meta: {
              duration: 1,
              changes: Number(info.changes),
              rows_read: 0,
              rows_written: Number(info.changes),
              last_row_id: Number(info.lastInsertRowid),
            },
          }
        })
        ok(response, results)
      } catch (error) {
        failure(response, 400, [
          { code: 7500, message: error instanceof Error ? error.message : String(error) },
        ])
      }
      return
    }

    notFound(response)
  }

  const projectResponse = (project: FakeCloudflarePagesProject) => ({
    id: project.id,
    name: project.name,
    subdomain: project.subdomain,
    production_branch: project.production_branch,
    domains: project.domains,
    created_on: project.created_on,
    build_config: {
      ...(project.build_config ?? {}),
      web_analytics_token: "hidden-analytics-token",
    },
    uses_functions: project.uses_functions,
    framework: project.framework,
    framework_version: project.framework_version,
    latest_deployment:
      project.latest_deployment === undefined
        ? null
        : (project.deployments.get(project.latest_deployment) ?? null),
    canonical_deployment:
      project.canonical_deployment === undefined
        ? null
        : (project.deployments.get(project.canonical_deployment) ?? null),
    env_vars: { SECRET: { value: "hidden-env-secret" } },
    deployment_configs: {
      production: { env_vars: { SECRET: { value: "hidden-env-secret" } } },
    },
  })

  const bucketResponse = (bucket: FakeCloudflareR2Bucket) => ({
    name: bucket.name,
    creation_date: bucket.creation_date,
    jurisdiction: bucket.jurisdiction,
    location: bucket.location,
    storage_class: bucket.storage_class,
  })

  const listen = async (port = 0): Promise<void> => {
    server = createServer((request, response) => {
      void handle(request, response).catch((error: unknown) => {
        if (!response.headersSent) {
          failure(response, 500, [
            { code: 10002, message: error instanceof Error ? error.message : String(error) },
          ])
        } else {
          response.end()
        }
      })
    })
    await new Promise<void>((resolve) => server?.listen(port, "127.0.0.1", resolve))
    const address = server?.address() as AddressInfo
    base = `http://127.0.0.1:${address.port}`
  }

  const close = async (): Promise<void> => {
    for (const database of d1.values()) database.db.close()
    await new Promise<void>((resolve) => {
      if (server === undefined) {
        resolve()
        return
      }
      server.close(() => resolve())
    })
  }

  return {
    get url(): string {
      return base
    },
    accounts,
    zones,
    settings,
    dns,
    workers,
    pages,
    r2,
    kv,
    d1,
    tokens,
    calls: (path?: string) =>
      path === undefined ? calls : calls.filter((call) => call.apiPath === path),
    purges,
    fail: (path: string, failure: FakeCloudflareFailure) => injections.set(path, failure),
    clearFailures: () => injections.clear(),
    listen,
    close,
    nowIso,
    hexId,
    uuid,
    addAccount,
    addZone,
    addSetting,
    addDns,
    addWorker,
    addPages,
    addBucket,
    addKv,
    addD1,
  }
}

export type FakeCloudflare = Awaited<ReturnType<typeof createFakeCloudflare>>
