import { bounded } from "../../../mail/library"

export const DNS_TYPES = [
  "A",
  "AAAA",
  "CAA",
  "CERT",
  "CNAME",
  "DNSKEY",
  "DS",
  "HTTPS",
  "LOC",
  "MX",
  "NAPTR",
  "NS",
  "OPENPGPKEY",
  "PTR",
  "SMIMEA",
  "SRV",
  "SSHFP",
  "SVCB",
  "TLSA",
  "TXT",
  "URI",
] as const

export type DnsType = (typeof DNS_TYPES)[number]

export const ZONE_STATUSES = ["initializing", "pending", "active", "moved"] as const

export const JURISDICTIONS = ["default", "eu", "us", "fedramp", "fedramp-high"] as const

export type Jurisdiction = (typeof JURISDICTIONS)[number]

const utf8 = (value: string) => new TextEncoder().encode(value).byteLength

const CONTROL = /[\p{Cc}\p{Cf}]/u

const HEX_ID = /^[0-9a-f]{32}$/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const WORKER_NAME = /^[a-z0-9_][a-z0-9-_]*$/
const PROJECT_NAME = /^[a-z0-9][a-z0-9-]*$/
const BUCKET_NAME = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/
const SETTING_ID = /^[a-z0-9_]+$/

function matching(value: string, pattern: RegExp, name: string, what: string): string {
  if (!pattern.test(value)) throw new Error(`${name} must be ${what}`)
  return value
}

function noSegments(value: string, name: string): string {
  const segments = value.split("/")
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new Error(`${name} must not contain a path segment that is . or ..`)
  }
  return value
}

export const accountIdOf = (value: string, name = "account_id") =>
  matching(value, HEX_ID, name, "a 32-character account id")

export const zoneIdOf = (value: string, name = "zone_id") =>
  matching(value, HEX_ID, name, "a 32-character zone id")

export const recordIdOf = (value: string, name = "record_id") =>
  matching(value, HEX_ID, name, "a 32-character DNS record id")

export const namespaceIdOf = (value: string, name = "namespace_id") =>
  matching(value, HEX_ID, name, "a 32-character Workers KV namespace id")

export const deploymentIdOf = (value: string, name = "deployment_id") =>
  matching(value, UUID, name, "a UUID")

export const databaseIdOf = (value: string, name = "database_id") =>
  matching(value, UUID, name, "a UUID")

export const versionIdOf = (value: string, name = "version_id") =>
  matching(value, UUID, name, "a UUID")

export const workerNameOf = (value: string, name = "worker") =>
  matching(value, WORKER_NAME, name, "a Worker name")

export const projectNameOf = (value: string, name = "project_name") =>
  matching(value, PROJECT_NAME, name, "a Pages project name")

export const bucketNameOf = (value: string, name = "bucket") => {
  if (value.length < 3 || value.length > 64) throw new Error(`${name} must be 3 to 64 characters`)
  return matching(value, BUCKET_NAME, name, "an R2 bucket name")
}

export const settingIdOf = (value: string, name = "setting_id") => {
  if (value.length > 64) throw new Error(`${name} must be at most 64 characters`)
  return matching(
    value,
    SETTING_ID,
    name,
    "a setting id of lower-case letters, digits and underscores",
  )
}

export function dnsTypeOf(value: string, name = "type"): DnsType {
  if ((DNS_TYPES as readonly string[]).includes(value)) return value as DnsType
  throw new Error(`${name} must be one of ${DNS_TYPES.join(", ")}`)
}

export function zoneStatusOf(value: string, name = "status"): string {
  if ((ZONE_STATUSES as readonly string[]).includes(value)) return value
  throw new Error(`${name} must be one of ${ZONE_STATUSES.join(", ")}`)
}

export function jurisdictionOf(value: string, name = "jurisdiction"): Jurisdiction {
  if ((JURISDICTIONS as readonly string[]).includes(value)) return value as Jurisdiction
  throw new Error(`${name} must be one of ${JURISDICTIONS.join(", ")}`)
}

export function pagesEnvOf(value: string, name = "env"): string {
  if (value === "production" || value === "preview") return value
  throw new Error(`${name} must be production or preview`)
}

export function textOf(value: string, name: string, max = 100_000): string {
  if (value.trim() === "") throw new Error(`${name} must not be blank`)
  if (CONTROL.test(value)) throw new Error(`${name} must not contain control characters`)
  if (value.length > max) throw new Error(`${name} must be at most ${max} characters`)
  return value
}

export function nameOf(value: string, name: string): string {
  return textOf(value, name, 255)
}

export function ttlOf(value: number, name = "ttl"): number {
  if (value === 1) return value
  if (!Number.isSafeInteger(value) || value < 60 || value > 86_400) {
    throw new Error(`${name} must be 1 (automatic) or an integer from 60 to 86400`)
  }
  return value
}

export function priorityOf(value: number, name = "priority"): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 65_535) {
    throw new Error(`${name} must be an integer from 0 to 65535`)
  }
  return value
}

export function tagsOf(value: readonly string[], name = "tags"): readonly string[] {
  return value.map((tag) => {
    if (tag.trim() === "") throw new Error(`${name} must not contain a blank tag`)
    if (CONTROL.test(tag)) throw new Error(`${name} must not contain control characters`)
    return tag
  })
}

export function commentsOf(value: string, name = "comment"): string {
  if (CONTROL.test(value)) throw new Error(`${name} must not contain control characters`)
  if (value.length > 100) throw new Error(`${name} must be at most 100 characters`)
  return value
}

export function r2KeyOf(value: string, name = "key"): string {
  if (value === "") throw new Error(`${name} must not be empty`)
  if (CONTROL.test(value)) throw new Error(`${name} must not contain control characters`)
  if (utf8(value) > 1024) throw new Error(`${name} must be at most 1024 bytes`)
  return noSegments(value, name)
}

export function kvKeyOf(value: string, name = "key"): string {
  if (value === "") throw new Error(`${name} must not be empty`)
  if (/\s/u.test(value)) throw new Error(`${name} must not contain whitespace`)
  if (CONTROL.test(value)) throw new Error(`${name} must not contain control characters`)
  if (utf8(value) > 512) throw new Error(`${name} must be at most 512 bytes`)
  return noSegments(value, name)
}

export function sqlOf(value: string, name = "sql"): string {
  if (value.trim() === "") throw new Error(`${name} must not be blank`)
  if (utf8(value) > 100_000) throw new Error(`${name} must be at most 100,000 bytes`)
  return value
}

export function paramsOf(value: readonly string[] | undefined): readonly string[] {
  if (value === undefined) return []
  return value.map((param, index) => {
    if (typeof param !== "string") throw new Error(`params[${index}] must be text`)
    return param
  })
}

export function pageOf(value: number | undefined, name = "page"): number {
  return bounded(value, 1, Number.MAX_SAFE_INTEGER, 1, name)
}

export function perPageOf(
  value: number | undefined,
  min: number,
  max: number,
  byDefault: number,
  name = "per_page",
): number {
  return bounded(value, min, max, byDefault, name)
}

export function limitOf(
  value: number | undefined,
  min: number,
  max: number,
  byDefault: number,
  name = "limit",
): number {
  return bounded(value, min, max, byDefault, name)
}

export function cursorOf(value: string | undefined, name = "cursor"): string | undefined {
  if (value === undefined) return undefined
  if (value === "" || value.length > 8192) throw new Error(`${name} must be 1 to 8192 characters`)
  if (CONTROL.test(value)) throw new Error(`${name} must not contain control characters`)
  return value
}
