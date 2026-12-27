import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { json, oneLine, sizeLabel } from "../../../mail/library"
import type { CloudflareR2Bucket, CloudflareR2Object } from "../cloudflare/answers"

export const R2ObjectFactsSchema = z.object({
  key: z.string(),
  size: z.number().nullable(),
  etag: z.string().nullable(),
  lastModified: z.string().nullable(),
})

export type R2ObjectFacts = z.infer<typeof R2ObjectFactsSchema>

export const R2ObjectSnapshotSchema = z.object({
  bucket: z.string(),
  key: z.string(),
  existing: R2ObjectFactsSchema.nullable(),
})

export function r2BucketData(bucket: CloudflareR2Bucket): ConnectorJson {
  return json({
    name: bucket.name,
    ...(bucket.creation_date === undefined ? {} : { creationDate: bucket.creation_date }),
    ...(bucket.jurisdiction === undefined ? {} : { jurisdiction: bucket.jurisdiction }),
    ...(bucket.location === undefined ? {} : { location: bucket.location }),
    ...(bucket.storage_class === undefined ? {} : { storageClass: bucket.storage_class }),
  })
}

export function r2BucketLine(bucket: CloudflareR2Bucket): string {
  const parts = [bucket.name]
  if (bucket.jurisdiction !== undefined) parts.push(bucket.jurisdiction)
  if (bucket.location !== undefined) parts.push(bucket.location)
  if (bucket.storage_class !== undefined) parts.push(bucket.storage_class)
  return `- ${parts.join(" · ")}`
}

export function r2ObjectData(object: CloudflareR2Object): ConnectorJson {
  return json({
    key: object.key,
    ...(object.size === undefined ? {} : { size: object.size }),
    ...(object.etag === undefined ? {} : { etag: object.etag }),
    ...(object.last_modified === undefined ? {} : { lastModified: object.last_modified }),
    ...(object.storage_class === undefined ? {} : { storageClass: object.storage_class }),
    ...(object.http_metadata === undefined
      ? {}
      : {
          contentType: object.http_metadata.contentType,
          ...(object.http_metadata.contentDisposition === undefined
            ? {}
            : { contentDisposition: object.http_metadata.contentDisposition }),
          ...(object.http_metadata.contentEncoding === undefined
            ? {}
            : { contentEncoding: object.http_metadata.contentEncoding }),
          ...(object.http_metadata.contentLanguage === undefined
            ? {}
            : { contentLanguage: object.http_metadata.contentLanguage }),
          ...(object.http_metadata.cacheControl === undefined
            ? {}
            : { cacheControl: object.http_metadata.cacheControl }),
        }),
    ...(object.custom_metadata === undefined || object.custom_metadata === null
      ? {}
      : { customMetadata: object.custom_metadata }),
  })
}

export function r2ObjectLine(object: CloudflareR2Object): string {
  const parts = [oneLine(object.key)]
  if (object.size !== undefined) parts.push(sizeLabel(object.size))
  if (object.etag !== undefined) parts.push(`etag ${object.etag}`)
  if (object.last_modified !== undefined) parts.push(object.last_modified)
  return `- ${parts.join(" · ")}`
}

export function r2ObjectFacts(object: CloudflareR2Object): R2ObjectFacts {
  return {
    key: object.key,
    size: object.size ?? null,
    etag: object.etag ?? null,
    lastModified: object.last_modified ?? null,
  }
}

export function r2ObjectFactsKey(facts: R2ObjectFacts | null): string {
  return facts === null ? "null" : JSON.stringify(facts)
}

export function r2ObjectFactsText(facts: R2ObjectFacts | null): string {
  if (facts === null) return "none"
  const parts = [oneLine(facts.key)]
  if (facts.size !== null) parts.push(sizeLabel(facts.size))
  if (facts.etag !== null) parts.push(`etag ${facts.etag}`)
  if (facts.lastModified !== null) parts.push(facts.lastModified)
  return parts.join(" · ")
}

export function r2ObjectDetailLines(facts: R2ObjectFacts): string[] {
  return [
    `- Key: ${oneLine(facts.key)}`,
    `- Size: ${facts.size === null ? "unknown" : sizeLabel(facts.size)}`,
    `- ETag: ${facts.etag ?? "none"}`,
    `- Last modified: ${facts.lastModified ?? "unknown"}`,
  ]
}
