import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import {
  AccountSchema,
  type CloudflareAccount,
  type CloudflareD1Database,
  type CloudflareD1QueryResult,
  type CloudflareDnsRecord,
  type CloudflareKvKey,
  type CloudflareKvNamespace,
  type CloudflarePageInfo,
  type CloudflarePagesDeployment,
  type CloudflarePagesLogs,
  type CloudflarePagesProject,
  type CloudflareR2Bucket,
  type CloudflareR2Object,
  type CloudflareR2PutResult,
  type CloudflareTokenVerify,
  type CloudflareWorker,
  type CloudflareWorkerDeployment,
  type CloudflareWorkerVersion,
  type CloudflareZone,
  type CloudflareZoneSetting,
  D1DatabaseSchema,
  D1QuerySchema,
  DnsRecordSchema,
  KvKeySchema,
  KvNamespaceSchema,
  PagesDeploymentSchema,
  PagesLogsSchema,
  PagesProjectSchema,
  R2BucketListSchema,
  R2ObjectSchema,
  R2PutResultSchema,
  TokenVerifySchema,
  WorkerDeploymentListSchema,
  WorkerDeploymentSchema,
  WorkerSchema,
  WorkerVersionSchema,
  ZoneSchema,
  ZoneSettingSchema,
} from "./answers"
import {
  CALL_TIMEOUT_MS,
  type CloudflareApi,
  type CloudflareCall,
  LONG_CALL_TIMEOUT_MS,
  MAX_ANSWER_BYTES,
} from "./api"
import { CloudflareError } from "./failure"

export interface PageRequest {
  readonly page: number
  readonly perPage: number
}

export interface AccountsRequest extends PageRequest {
  readonly name?: string
}

export interface ZonesRequest extends PageRequest {
  readonly accountId?: string
  readonly name?: string
  readonly status?: string
}

export interface DnsListRequest extends PageRequest {
  readonly type?: string
  readonly name?: string
  readonly content?: string
  readonly proxied?: boolean
  readonly comment?: string
  readonly order?: string
  readonly direction?: "asc" | "desc"
}

export interface WorkerListRequest extends PageRequest {
  readonly orderBy?: string
  readonly order?: "asc" | "desc"
}

export interface WorkerDeploymentListRequest extends PageRequest {
  readonly since?: string
  readonly until?: string
}

export interface PagesDeploymentListRequest extends PageRequest {
  readonly env?: string
}

export interface D1ListRequest extends PageRequest {
  readonly name?: string
}

export interface R2BucketListRequest {
  readonly perPage: number
  readonly cursor?: string
  readonly nameContains?: string
  readonly startAfter?: string
  readonly jurisdiction?: string
}

export interface R2ObjectListRequest {
  readonly perPage: number
  readonly cursor?: string
  readonly prefix?: string
  readonly delimiter?: string
  readonly startAfter?: string
  readonly jurisdiction?: string
}

export interface KvNamespaceListRequest extends PageRequest {
  readonly order?: "id" | "title"
  readonly direction?: "asc" | "desc"
}

export interface KvKeyListRequest {
  readonly limit: number
  readonly cursor?: string
  readonly prefix?: string
}

export interface CloudflarePage<T> {
  readonly items: readonly T[]
  readonly info?: CloudflarePageInfo
}

export interface CloudflareRawAnswer {
  readonly data: Uint8Array
  readonly headers: Readonly<Record<string, string>>
  readonly truncated: boolean
}

export interface CloudflareClient {
  verifyToken(signal: AbortSignal): Promise<CloudflareTokenVerify>
  accounts(
    request: AccountsRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareAccount>>
  zones(request: ZonesRequest, signal: AbortSignal): Promise<CloudflarePage<CloudflareZone>>
  zone(zoneId: string, signal: AbortSignal): Promise<CloudflareZone>
  zoneSetting(
    zoneId: string,
    settingId: string,
    signal: AbortSignal,
  ): Promise<CloudflareZoneSetting>
  dnsRecords(
    zoneId: string,
    request: DnsListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareDnsRecord>>
  dnsRecord(zoneId: string, recordId: string, signal: AbortSignal): Promise<CloudflareDnsRecord>
  createDnsRecord(
    zoneId: string,
    body: ConnectorJson,
    signal: AbortSignal,
  ): Promise<CloudflareDnsRecord>
  updateDnsRecord(
    zoneId: string,
    recordId: string,
    body: ConnectorJson,
    signal: AbortSignal,
  ): Promise<CloudflareDnsRecord>
  deleteDnsRecord(zoneId: string, recordId: string, signal: AbortSignal): Promise<void>
  workers(
    accountId: string,
    request: WorkerListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareWorker>>
  worker(accountId: string, worker: string, signal: AbortSignal): Promise<CloudflareWorker>
  workerLatestVersion(
    accountId: string,
    worker: string,
    signal: AbortSignal,
  ): Promise<CloudflareWorkerVersion>
  workerVersion(
    accountId: string,
    worker: string,
    versionId: string,
    signal: AbortSignal,
  ): Promise<CloudflareWorkerVersion>
  workerVersions(
    accountId: string,
    worker: string,
    request: PageRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareWorkerVersion>>
  workerDeployments(
    accountId: string,
    worker: string,
    request: WorkerDeploymentListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareWorkerDeployment>>
  createWorkerDeployment(
    accountId: string,
    worker: string,
    body: ConnectorJson,
    signal: AbortSignal,
  ): Promise<CloudflareWorkerDeployment>
  pagesProjects(
    accountId: string,
    request: PageRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflarePagesProject>>
  pagesProject(
    accountId: string,
    project: string,
    signal: AbortSignal,
  ): Promise<CloudflarePagesProject>
  pagesDeployments(
    accountId: string,
    project: string,
    request: PagesDeploymentListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflarePagesDeployment>>
  pagesDeployment(
    accountId: string,
    project: string,
    deploymentId: string,
    signal: AbortSignal,
  ): Promise<CloudflarePagesDeployment>
  pagesLogs(
    accountId: string,
    project: string,
    deploymentId: string,
    signal: AbortSignal,
  ): Promise<CloudflarePagesLogs>
  retryPagesDeployment(
    accountId: string,
    project: string,
    deploymentId: string,
    signal: AbortSignal,
  ): Promise<CloudflarePagesDeployment>
  rollbackPagesDeployment(
    accountId: string,
    project: string,
    deploymentId: string,
    signal: AbortSignal,
  ): Promise<CloudflarePagesDeployment>
  r2Buckets(
    accountId: string,
    request: R2BucketListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareR2Bucket>>
  r2Objects(
    accountId: string,
    bucket: string,
    request: R2ObjectListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareR2Object>>
  r2Object(
    accountId: string,
    bucket: string,
    key: string,
    maxBytes: number,
    jurisdiction: string | undefined,
    signal: AbortSignal,
  ): Promise<CloudflareRawAnswer>
  putR2Object(
    accountId: string,
    bucket: string,
    key: string,
    data: Uint8Array,
    contentType: string,
    jurisdiction: string | undefined,
    signal: AbortSignal,
  ): Promise<CloudflareR2PutResult>
  deleteR2Object(
    accountId: string,
    bucket: string,
    key: string,
    jurisdiction: string | undefined,
    signal: AbortSignal,
  ): Promise<void>
  kvNamespaces(
    accountId: string,
    request: KvNamespaceListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareKvNamespace>>
  kvKeys(
    accountId: string,
    namespaceId: string,
    request: KvKeyListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareKvKey>>
  kvValue(
    accountId: string,
    namespaceId: string,
    key: string,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<CloudflareRawAnswer>
  putKvValue(
    accountId: string,
    namespaceId: string,
    key: string,
    value: Uint8Array,
    options: { readonly expiration?: number; readonly expirationTtl?: number },
    signal: AbortSignal,
  ): Promise<void>
  deleteKvValue(
    accountId: string,
    namespaceId: string,
    key: string,
    signal: AbortSignal,
  ): Promise<void>
  d1Databases(
    accountId: string,
    request: D1ListRequest,
    signal: AbortSignal,
  ): Promise<CloudflarePage<CloudflareD1Database>>
  d1Database(
    accountId: string,
    databaseId: string,
    signal: AbortSignal,
  ): Promise<CloudflareD1Database>
  d1Query(
    accountId: string,
    databaseId: string,
    sql: string,
    params: readonly string[],
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<CloudflareD1QueryResult[]>
  purgeCache(zoneId: string, body: ConnectorJson, signal: AbortSignal): Promise<void>
}

const jsonOf = (value: unknown): ConnectorJson =>
  JSON.parse(JSON.stringify(value ?? null)) as ConnectorJson

const queryOf = (
  values: Readonly<Record<string, string | number | boolean | undefined>>,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, String(value)]),
  )

const pageQuery = (request: PageRequest): Record<string, string> =>
  queryOf({ page: request.page, per_page: request.perPage })

function resultOf<T>(answer: { readonly result: unknown }, schema: z.ZodType<T>, path: string): T {
  const parsed = schema.safeParse(answer.result)
  if (!parsed.success) {
    throw new CloudflareError({
      kind: "unexpected",
      path,
      problem: "the result did not have the expected shape",
    })
  }
  return parsed.data
}

function pageResult<T>(
  answer: { readonly result: unknown; readonly info?: CloudflarePageInfo },
  schema: z.ZodType<T>,
  path: string,
): CloudflarePage<T> {
  const items = resultOf(answer, z.array(schema), path)
  return { items, ...(answer.info === undefined ? {} : { info: answer.info }) }
}

const scoped = (value: string): string => encodeURIComponent(value)

const jurisdictionHeader = (
  jurisdiction: string | undefined,
): Readonly<Record<string, string>> | undefined =>
  jurisdiction === undefined ? undefined : { "cf-r2-jurisdiction": jurisdiction }

export function createCloudflareClient(api: CloudflareApi): CloudflareClient {
  const data = async <T>(
    call: CloudflareCall,
    schema: z.ZodType<T>,
    signal: AbortSignal,
  ): Promise<T> => resultOf(await api.call(call, signal), schema, call.path)
  const page = async <T>(
    call: CloudflareCall,
    schema: z.ZodType<T>,
    signal: AbortSignal,
  ): Promise<CloudflarePage<T>> => pageResult(await api.call(call, signal), schema, call.path)
  const done = async (call: CloudflareCall, signal: AbortSignal): Promise<void> => {
    await api.call(call, signal)
  }
  const call = (
    method: CloudflareCall["method"],
    path: string,
    options: {
      readonly query?: Readonly<Record<string, string>>
      readonly body?: CloudflareCall["body"]
      readonly headers?: Readonly<Record<string, string>>
      readonly maxResponseBytes?: number
      readonly timeoutMs?: number
      readonly accept?: string
    } = {},
  ): CloudflareCall => ({
    method,
    path,
    ...(options.query === undefined ? {} : { query: options.query }),
    ...(options.body === undefined ? {} : { body: options.body }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
    ...(options.maxResponseBytes === undefined
      ? {}
      : { maxResponseBytes: options.maxResponseBytes }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.accept === undefined ? {} : { accept: options.accept }),
  })
  const jsonBody = (value: unknown) => ({ kind: "json" as const, value: jsonOf(value) })

  return {
    verifyToken: (signal) => data(call("GET", "/user/tokens/verify"), TokenVerifySchema, signal),
    accounts: (request, signal) =>
      page(
        call("GET", "/accounts", { query: queryOf({ name: request.name, ...pageQuery(request) }) }),
        AccountSchema,
        signal,
      ),
    zones: (request, signal) =>
      page(
        call("GET", "/zones", {
          query: queryOf({
            "account.id": request.accountId,
            name: request.name,
            status: request.status,
            ...pageQuery(request),
          }),
        }),
        ZoneSchema,
        signal,
      ),
    zone: (zoneId, signal) => data(call("GET", `/zones/${scoped(zoneId)}`), ZoneSchema, signal),
    zoneSetting: (zoneId, settingId, signal) =>
      data(
        call("GET", `/zones/${scoped(zoneId)}/settings/${scoped(settingId)}`),
        ZoneSettingSchema,
        signal,
      ),
    dnsRecords: (zoneId, request, signal) =>
      page(
        call("GET", `/zones/${scoped(zoneId)}/dns_records`, {
          query: queryOf({
            type: request.type,
            name: request.name,
            content: request.content,
            proxied: request.proxied,
            comment: request.comment,
            order: request.order,
            direction: request.direction,
            ...pageQuery(request),
          }),
        }),
        DnsRecordSchema,
        signal,
      ),
    dnsRecord: (zoneId, recordId, signal) =>
      data(
        call("GET", `/zones/${scoped(zoneId)}/dns_records/${scoped(recordId)}`),
        DnsRecordSchema,
        signal,
      ),
    createDnsRecord: (zoneId, body, signal) =>
      data(
        call("POST", `/zones/${scoped(zoneId)}/dns_records`, { body: jsonBody(body) }),
        DnsRecordSchema,
        signal,
      ),
    updateDnsRecord: (zoneId, recordId, body, signal) =>
      data(
        call("PATCH", `/zones/${scoped(zoneId)}/dns_records/${scoped(recordId)}`, {
          body: jsonBody(body),
        }),
        DnsRecordSchema,
        signal,
      ),
    deleteDnsRecord: (zoneId, recordId, signal) =>
      done(call("DELETE", `/zones/${scoped(zoneId)}/dns_records/${scoped(recordId)}`), signal),
    workers: (accountId, request, signal) =>
      page(
        call("GET", `/accounts/${scoped(accountId)}/workers/workers`, {
          query: queryOf({
            order_by: request.orderBy,
            order: request.order,
            ...pageQuery(request),
          }),
        }),
        WorkerSchema,
        signal,
      ),
    worker: (accountId, worker, signal) =>
      data(
        call("GET", `/accounts/${scoped(accountId)}/workers/workers/${scoped(worker)}`),
        WorkerSchema,
        signal,
      ),
    workerLatestVersion: (accountId, worker, signal) =>
      data(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/workers/workers/${scoped(worker)}/versions/latest`,
        ),
        WorkerVersionSchema,
        signal,
      ),
    workerVersion: (accountId, worker, versionId, signal) =>
      data(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/workers/workers/${scoped(worker)}/versions/${scoped(versionId)}`,
        ),
        WorkerVersionSchema,
        signal,
      ),
    workerVersions: (accountId, worker, request, signal) =>
      page(
        call("GET", `/accounts/${scoped(accountId)}/workers/workers/${scoped(worker)}/versions`, {
          query: pageQuery(request),
        }),
        WorkerVersionSchema,
        signal,
      ),
    workerDeployments: async (accountId, worker, request, signal) => {
      const answer = await api.call(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/workers/scripts/${scoped(worker)}/deployments`,
          {
            query: queryOf({
              since: request.since,
              until: request.until,
              ...pageQuery(request),
            }),
          },
        ),
        signal,
      )
      const parsed = resultOf(answer, WorkerDeploymentListSchema, "/workers/deployments")
      return {
        items: parsed.deployments,
        ...(answer.info === undefined ? {} : { info: answer.info }),
      }
    },
    createWorkerDeployment: (accountId, worker, body, signal) =>
      data(
        call(
          "POST",
          `/accounts/${scoped(accountId)}/workers/scripts/${scoped(worker)}/deployments`,
          {
            body: jsonBody(body),
          },
        ),
        WorkerDeploymentSchema,
        signal,
      ),
    pagesProjects: (accountId, request, signal) =>
      page(
        call("GET", `/accounts/${scoped(accountId)}/pages/projects`, { query: pageQuery(request) }),
        PagesProjectSchema,
        signal,
      ),
    pagesProject: (accountId, project, signal) =>
      data(
        call("GET", `/accounts/${scoped(accountId)}/pages/projects/${scoped(project)}`),
        PagesProjectSchema,
        signal,
      ),
    pagesDeployments: (accountId, project, request, signal) =>
      page(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/pages/projects/${scoped(project)}/deployments`,
          {
            query: queryOf({ env: request.env, ...pageQuery(request) }),
          },
        ),
        PagesDeploymentSchema,
        signal,
      ),
    pagesDeployment: (accountId, project, deploymentId, signal) =>
      data(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/pages/projects/${scoped(project)}/deployments/${scoped(deploymentId)}`,
        ),
        PagesDeploymentSchema,
        signal,
      ),
    pagesLogs: (accountId, project, deploymentId, signal) =>
      data(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/pages/projects/${scoped(project)}/deployments/${scoped(deploymentId)}/history/logs`,
        ),
        PagesLogsSchema,
        signal,
      ),
    retryPagesDeployment: (accountId, project, deploymentId, signal) =>
      data(
        call(
          "POST",
          `/accounts/${scoped(accountId)}/pages/projects/${scoped(project)}/deployments/${scoped(deploymentId)}/retry`,
        ),
        PagesDeploymentSchema,
        signal,
      ),
    rollbackPagesDeployment: (accountId, project, deploymentId, signal) =>
      data(
        call(
          "POST",
          `/accounts/${scoped(accountId)}/pages/projects/${scoped(project)}/deployments/${scoped(deploymentId)}/rollback`,
        ),
        PagesDeploymentSchema,
        signal,
      ),
    r2Buckets: async (accountId, request, signal) => {
      const path = `/accounts/${scoped(accountId)}/r2/buckets`
      const answer = await api.call(
        call("GET", path, {
          query: queryOf({
            cursor: request.cursor,
            name_contains: request.nameContains,
            start_after: request.startAfter,
            per_page: request.perPage,
          }),
          headers: jurisdictionHeader(request.jurisdiction),
        }),
        signal,
      )
      const parsed = resultOf(answer, R2BucketListSchema, path)
      return { items: parsed.buckets, ...(answer.info === undefined ? {} : { info: answer.info }) }
    },
    r2Objects: (accountId, bucket, request, signal) =>
      page(
        call("GET", `/accounts/${scoped(accountId)}/r2/buckets/${scoped(bucket)}/objects`, {
          query: queryOf({
            cursor: request.cursor,
            prefix: request.prefix,
            delimiter: request.delimiter,
            start_after: request.startAfter,
            per_page: request.perPage,
          }),
          headers: jurisdictionHeader(request.jurisdiction),
        }),
        R2ObjectSchema,
        signal,
      ),
    r2Object: async (accountId, bucket, key, maxBytes, jurisdiction, signal) => {
      const answer = await api.raw(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/r2/buckets/${scoped(bucket)}/objects/${encodeURIComponent(key)}`,
          {
            maxResponseBytes: maxBytes,
            timeoutMs: LONG_CALL_TIMEOUT_MS,
            accept: "application/octet-stream",
            headers: jurisdictionHeader(jurisdiction),
          },
        ),
        signal,
      )
      return { data: answer.body, headers: answer.headers, truncated: answer.truncated }
    },
    putR2Object: (accountId, bucket, key, bytes, contentType, jurisdiction, signal) =>
      data(
        call(
          "PUT",
          `/accounts/${scoped(accountId)}/r2/buckets/${scoped(bucket)}/objects/${encodeURIComponent(key)}`,
          {
            body: { kind: "bytes", type: contentType, data: bytes },
            maxResponseBytes: MAX_ANSWER_BYTES,
            timeoutMs: LONG_CALL_TIMEOUT_MS,
            headers: jurisdictionHeader(jurisdiction),
          },
        ),
        R2PutResultSchema,
        signal,
      ),
    deleteR2Object: (accountId, bucket, key, jurisdiction, signal) =>
      done(
        call(
          "DELETE",
          `/accounts/${scoped(accountId)}/r2/buckets/${scoped(bucket)}/objects/${encodeURIComponent(key)}`,
          { headers: jurisdictionHeader(jurisdiction) },
        ),
        signal,
      ),
    kvNamespaces: (accountId, request, signal) =>
      page(
        call("GET", `/accounts/${scoped(accountId)}/storage/kv/namespaces`, {
          query: queryOf({
            order: request.order,
            direction: request.direction,
            ...pageQuery(request),
          }),
        }),
        KvNamespaceSchema,
        signal,
      ),
    kvKeys: (accountId, namespaceId, request, signal) =>
      page(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/storage/kv/namespaces/${scoped(namespaceId)}/keys`,
          {
            query: queryOf({
              prefix: request.prefix,
              cursor: request.cursor,
              limit: request.limit,
            }),
          },
        ),
        KvKeySchema,
        signal,
      ),
    kvValue: async (accountId, namespaceId, key, maxBytes, signal) => {
      const answer = await api.raw(
        call(
          "GET",
          `/accounts/${scoped(accountId)}/storage/kv/namespaces/${scoped(namespaceId)}/values/${encodeURIComponent(key)}`,
          {
            maxResponseBytes: maxBytes,
            timeoutMs: LONG_CALL_TIMEOUT_MS,
            accept: "application/octet-stream",
          },
        ),
        signal,
      )
      return { data: answer.body, headers: answer.headers, truncated: answer.truncated }
    },
    putKvValue: async (accountId, namespaceId, key, value, options, signal) => {
      await api.call(
        call(
          "PUT",
          `/accounts/${scoped(accountId)}/storage/kv/namespaces/${scoped(namespaceId)}/values/${encodeURIComponent(key)}`,
          {
            query: queryOf({
              expiration: options.expiration,
              expiration_ttl: options.expirationTtl,
            }),
            body: { kind: "bytes", type: "application/octet-stream", data: value },
            maxResponseBytes: MAX_ANSWER_BYTES,
            timeoutMs: LONG_CALL_TIMEOUT_MS,
          },
        ),
        signal,
      )
    },
    deleteKvValue: (accountId, namespaceId, key, signal) =>
      done(
        call(
          "DELETE",
          `/accounts/${scoped(accountId)}/storage/kv/namespaces/${scoped(namespaceId)}/values/${encodeURIComponent(key)}`,
        ),
        signal,
      ),
    d1Databases: (accountId, request, signal) =>
      page(
        call("GET", `/accounts/${scoped(accountId)}/d1/database`, {
          query: queryOf({ name: request.name, ...pageQuery(request) }),
        }),
        D1DatabaseSchema,
        signal,
      ),
    d1Database: (accountId, databaseId, signal) =>
      data(
        call("GET", `/accounts/${scoped(accountId)}/d1/database/${scoped(databaseId)}`),
        D1DatabaseSchema,
        signal,
      ),
    d1Query: (accountId, databaseId, sql, params, maxBytes, signal) =>
      data(
        call("POST", `/accounts/${scoped(accountId)}/d1/database/${scoped(databaseId)}/query`, {
          body: jsonBody({ sql, ...(params.length === 0 ? {} : { params }) }),
          maxResponseBytes: maxBytes,
          timeoutMs: LONG_CALL_TIMEOUT_MS,
        }),
        D1QuerySchema,
        signal,
      ),
    purgeCache: (zoneId, body, signal) =>
      done(call("POST", `/zones/${scoped(zoneId)}/purge_cache`, { body: jsonBody(body) }), signal),
  }
}

export { CALL_TIMEOUT_MS }
