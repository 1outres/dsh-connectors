import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { json, oneLine } from "../../../mail/library"
import type { CloudflareKvKey, CloudflareKvNamespace } from "../cloudflare/answers"

export const KvKeyFactsSchema = z.object({
  expiration: z.number().nullable(),
  metadata: z.unknown().nullable(),
  valuePreview: z.string().nullable(),
  valueTruncated: z.boolean(),
})

export type KvKeyFacts = z.infer<typeof KvKeyFactsSchema>

export const KvKeySnapshotSchema = z.object({
  namespaceId: z.string(),
  key: z.string(),
  existing: KvKeyFactsSchema.nullable(),
})

export function kvNamespaceData(namespace: CloudflareKvNamespace): ConnectorJson {
  return json({
    id: namespace.id,
    title: namespace.title,
    ...(namespace.jurisdiction === undefined ? {} : { jurisdiction: namespace.jurisdiction }),
    ...(namespace.mode === undefined ? {} : { mode: namespace.mode }),
    ...(namespace.supports_url_encoding === undefined
      ? {}
      : { supportsUrlEncoding: namespace.supports_url_encoding }),
  })
}

export function kvNamespaceLine(namespace: CloudflareKvNamespace): string {
  const parts = [namespace.title, `id ${namespace.id}`]
  if (namespace.jurisdiction !== undefined && namespace.jurisdiction !== null)
    parts.push(namespace.jurisdiction)
  if (namespace.mode !== undefined) parts.push(namespace.mode)
  return `- ${parts.join(" · ")}`
}

export function kvKeyData(key: CloudflareKvKey): ConnectorJson {
  return json({
    name: key.name,
    ...(key.expiration === undefined ? {} : { expiration: key.expiration }),
    ...(key.metadata === undefined ? {} : { metadata: key.metadata }),
  })
}

function metadataText(metadata: unknown): string {
  if (metadata === undefined || metadata === null) return ""
  const text = oneLine(JSON.stringify(metadata))
  return ` · metadata ${text.length > 200 ? `${text.slice(0, 197)}...` : text}`
}

export function kvKeyLine(key: CloudflareKvKey): string {
  return `- ${key.name}${key.expiration === undefined ? "" : ` · expires ${key.expiration}`}${metadataText(key.metadata)}`
}

export function kvKeyFactsOf(
  key: CloudflareKvKey | undefined,
  valuePreview: string | null,
  valueTruncated: boolean,
): KvKeyFacts | null {
  if (key === undefined) return null
  return {
    expiration: key.expiration ?? null,
    metadata: key.metadata ?? null,
    valuePreview,
    valueTruncated,
  }
}

export function kvKeyFactsKey(facts: KvKeyFacts | null): string {
  return facts === null ? "null" : JSON.stringify(facts)
}

export function kvKeyFactsText(facts: KvKeyFacts | null): string {
  if (facts === null) return "none"
  const parts = [`expires ${facts.expiration ?? "never"}`]
  if (facts.metadata !== undefined && facts.metadata !== null) {
    const metadata = oneLine(JSON.stringify(facts.metadata))
    parts.push(`metadata ${metadata.length > 200 ? `${metadata.slice(0, 197)}...` : metadata}`)
  }
  if (facts.valuePreview !== null) {
    const preview = oneLine(facts.valuePreview.slice(0, 200))
    parts.push(
      `value ${preview}${facts.valuePreview.length > 200 ? "..." : ""}${facts.valueTruncated ? " (more)" : ""}`,
    )
  }
  return parts.join(" · ")
}

export function kvValueLabel(key: string, expiration: string | undefined): string {
  return expiration === undefined
    ? `Workers KV value ${key}`
    : `Workers KV value ${key} (expires ${expiration})`
}
