import { z } from "zod"

export function problemOf(error: z.ZodError, prefix?: string): string {
  const [issue] = error.issues
  if (issue === undefined) throw new Error("the shape check reported no issue")
  const where = [prefix, ...issue.path.map(String)].filter(
    (part): part is string => part !== undefined && part !== "",
  )
  return where.length === 0 ? issue.message : `${where.join(".")}: ${issue.message}`
}

export const ApiErrorSchema = z.object({
  code: z.number(),
  message: z.string(),
})

export type CloudflareApiError = z.infer<typeof ApiErrorSchema>

export const EnvelopeSchema = z.object({
  success: z.boolean(),
  errors: z
    .array(ApiErrorSchema)
    .nullish()
    .transform((value) => value ?? []),
  messages: z
    .array(z.unknown())
    .nullish()
    .transform((value) => value ?? []),
  result: z.unknown().optional(),
  result_info: z.unknown().optional(),
})

export const PageInfoSchema = z.object({
  page: z.number().int().optional(),
  per_page: z.number().int().optional(),
  total_count: z.number().int().optional(),
  total_pages: z.number().int().optional(),
  count: z.number().int().optional(),
  cursor: z.string().nullable().optional(),
  prev_cursor: z.string().nullable().optional(),
  is_truncated: z.boolean().optional(),
  delimited: z.array(z.string()).optional(),
})

export type CloudflarePageInfo = z.infer<typeof PageInfoSchema>

export const TokenVerifySchema = z.object({
  id: z.string(),
  status: z.string(),
  expires_on: z.string().nullable().optional(),
  not_before: z.string().nullable().optional(),
})

export type CloudflareTokenVerify = z.infer<typeof TokenVerifySchema>

export const AccountSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string().optional(),
})

export type CloudflareAccount = z.infer<typeof AccountSchema>

export const ZoneAccountSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
})

export const ZoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string().optional(),
  account: ZoneAccountSchema,
  plan: z
    .object({
      id: z.string().optional(),
      name: z.string().optional(),
    })
    .optional(),
  name_servers: z.array(z.string()).optional(),
  type: z.string().optional(),
  created_on: z.string().optional(),
  modified_on: z.string().optional(),
  activated_on: z.string().nullable().optional(),
  paused: z.boolean().optional(),
  development_mode: z.number().optional(),
})

export type CloudflareZone = z.infer<typeof ZoneSchema>

export const ZoneSettingSchema = z.object({
  id: z.string(),
  value: z.unknown().optional(),
  enabled: z.boolean().optional(),
  editable: z.boolean().optional(),
  modified_on: z.string().nullable().optional(),
})

export type CloudflareZoneSetting = z.infer<typeof ZoneSettingSchema>

export const DnsRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  content: z.string().nullable().optional(),
  data: z.unknown().optional(),
  ttl: z.number().optional(),
  proxied: z.boolean().optional(),
  proxiable: z.boolean().optional(),
  priority: z.number().nullable().optional(),
  comment: z.string().nullable().optional(),
  tags: z.array(z.string()).optional(),
  created_on: z.string().optional(),
  modified_on: z.string().optional(),
  meta: z.unknown().optional(),
})

export type CloudflareDnsRecord = z.infer<typeof DnsRecordSchema>

export const WorkerSchema = z.object({
  id: z.string(),
  name: z.string(),
  created_on: z.string().optional(),
  updated_on: z.string().optional(),
  deployed_on: z.string().nullable().optional(),
  logpush: z.boolean().optional(),
  observability: z.unknown().optional(),
  tags: z.array(z.string()).optional(),
  tail_consumers: z.array(z.unknown()).optional(),
  subdomain: z
    .object({
      enabled: z.boolean().optional(),
      url: z.string().optional(),
      previews_enabled: z.boolean().optional(),
      preview_url_suffix: z.string().optional(),
    })
    .optional(),
  references: z.unknown().optional(),
})

export type CloudflareWorker = z.infer<typeof WorkerSchema>

export const BindingSchema = z.record(z.string(), z.unknown())

export type CloudflareBinding = z.infer<typeof BindingSchema>

export const WorkerVersionSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  created_on: z.string(),
  annotations: z.record(z.string(), z.string()).optional(),
  compatibility_date: z.string().optional(),
  compatibility_flags: z.array(z.string()).optional(),
  limits: z.record(z.string(), z.number()).optional(),
  bindings: z.array(BindingSchema).optional(),
  urls: z.array(z.string()).optional(),
  main_module: z.string().optional(),
  source: z.string().optional(),
})

export type CloudflareWorkerVersion = z.infer<typeof WorkerVersionSchema>

export const WorkerDeploymentSchema = z.object({
  id: z.string(),
  created_on: z.string(),
  source: z.string().optional(),
  strategy: z.string().optional(),
  versions: z.array(
    z.object({
      version_id: z.string(),
      percentage: z.number(),
    }),
  ),
  annotations: z.record(z.string(), z.string()).optional(),
  author_email: z.string().optional(),
})

export type CloudflareWorkerDeployment = z.infer<typeof WorkerDeploymentSchema>

export const WorkerDeploymentListSchema = z.object({
  deployments: z.array(WorkerDeploymentSchema),
})

const PagesStageSchema = z.object({
  name: z.string().optional(),
  status: z.string().optional(),
  started_on: z.string().nullable().optional(),
  ended_on: z.string().nullable().optional(),
})

export const PagesDeploymentSchema = z.object({
  id: z.string(),
  short_id: z.string().optional(),
  created_on: z.string().optional(),
  modified_on: z.string().optional(),
  environment: z.string().optional(),
  url: z.string().optional(),
  aliases: z.array(z.string()).nullable().optional(),
  latest_stage: PagesStageSchema.optional(),
  stages: z.array(PagesStageSchema).optional(),
  deployment_trigger: z
    .object({
      type: z.string().optional(),
      metadata: z
        .object({
          branch: z.string().nullable().optional(),
          commit_hash: z.string().nullable().optional(),
          commit_message: z.string().nullable().optional(),
          commit_dirty: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
  is_skipped: z.boolean().optional(),
  skip_reason: z.string().nullable().optional(),
  uses_functions: z.boolean().nullable().optional(),
})

export type CloudflarePagesDeployment = z.infer<typeof PagesDeploymentSchema>

const PagesBuildConfigSchema = z.object({
  build_command: z.string().nullable().optional(),
  destination_dir: z.string().nullable().optional(),
  root_dir: z.string().nullable().optional(),
  build_caching: z.boolean().nullable().optional(),
})

export const PagesProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  subdomain: z.string().optional(),
  production_branch: z.string().optional(),
  domains: z.array(z.string()).optional(),
  created_on: z.string().optional(),
  build_config: PagesBuildConfigSchema.optional(),
  uses_functions: z.boolean().nullable().optional(),
  framework: z.string().optional(),
  framework_version: z.string().optional(),
  latest_deployment: PagesDeploymentSchema.nullable().optional(),
  canonical_deployment: PagesDeploymentSchema.nullable().optional(),
})

export type CloudflarePagesProject = z.infer<typeof PagesProjectSchema>

export const PagesLogsSchema = z.object({
  data: z.array(
    z.object({
      line: z.string(),
      ts: z.string(),
    }),
  ),
  total: z.number().int().optional(),
  includes_container_logs: z.boolean().optional(),
})

export type CloudflarePagesLogs = z.infer<typeof PagesLogsSchema>

export const R2BucketSchema = z.object({
  name: z.string(),
  creation_date: z.string().optional(),
  jurisdiction: z.string().optional(),
  location: z.string().optional(),
  storage_class: z.string().optional(),
})

export type CloudflareR2Bucket = z.infer<typeof R2BucketSchema>

export const R2BucketListSchema = z.object({
  buckets: z.array(R2BucketSchema),
})

export const R2ObjectSchema = z.object({
  key: z.string(),
  size: z.number().optional(),
  etag: z.string().optional(),
  last_modified: z.string().optional(),
  storage_class: z.string().optional(),
  http_metadata: z
    .object({
      contentType: z.string().optional(),
      contentDisposition: z.string().optional(),
      contentEncoding: z.string().optional(),
      contentLanguage: z.string().optional(),
      cacheControl: z.string().optional(),
      cacheExpiry: z.string().optional(),
    })
    .optional(),
  custom_metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  ssec: z.boolean().optional(),
})

export type CloudflareR2Object = z.infer<typeof R2ObjectSchema>

export const R2PutResultSchema = z.object({
  etag: z.string().optional(),
  key: z.string().optional(),
  size: z.string().optional(),
  storage_class: z.string().optional(),
  uploaded: z.string().optional(),
  version: z.string().optional(),
})

export type CloudflareR2PutResult = z.infer<typeof R2PutResultSchema>

export const R2DeleteResultSchema = z.object({
  key: z.string().optional(),
})

export const KvNamespaceSchema = z.object({
  id: z.string(),
  title: z.string(),
  jurisdiction: z.string().nullable().optional(),
  mode: z.string().optional(),
  supports_url_encoding: z.boolean().optional(),
})

export type CloudflareKvNamespace = z.infer<typeof KvNamespaceSchema>

export const KvKeySchema = z.object({
  name: z.string(),
  expiration: z.number().optional(),
  metadata: z.unknown().optional(),
})

export type CloudflareKvKey = z.infer<typeof KvKeySchema>

export const D1DatabaseSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  file_size: z.number().optional(),
  created_at: z.string().optional(),
  jurisdiction: z.string().nullable().optional(),
  version: z.string().optional(),
  num_tables: z.number().optional(),
})

export type CloudflareD1Database = z.infer<typeof D1DatabaseSchema>

export const D1QueryResultSchema = z.object({
  results: z.array(z.record(z.string(), z.unknown())),
  success: z.boolean(),
  meta: z.record(z.string(), z.unknown()).optional(),
})

export type CloudflareD1QueryResult = z.infer<typeof D1QueryResultSchema>

export const D1QuerySchema = z.array(D1QueryResultSchema)
