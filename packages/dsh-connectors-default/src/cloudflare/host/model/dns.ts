import type { ConnectorPreviewField } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import type { CloudflareDnsRecord } from "../cloudflare/answers"

export const DnsRecordFactsSchema = z.object({
  id: z.string(),
  type: z.string(),
  name: z.string(),
  content: z.string(),
  ttl: z.number().nullable(),
  proxied: z.boolean().nullable(),
  priority: z.number().nullable(),
  comment: z.string().nullable(),
  tags: z.array(z.string()),
})

export type DnsRecordFacts = z.infer<typeof DnsRecordFactsSchema>

export const DnsCreateSnapshotSchema = z.object({
  zoneName: z.string(),
  existing: z.array(DnsRecordFactsSchema),
})

export const DnsRecordSnapshotSchema = z.object({
  zoneName: z.string(),
  record: DnsRecordFactsSchema,
})

export const DNS_FIELDS = [
  "type",
  "name",
  "content",
  "ttl",
  "proxied",
  "priority",
  "comment",
  "tags",
] as const

export type DnsField = (typeof DNS_FIELDS)[number]

export interface DnsRecordChange {
  readonly type?: string
  readonly name?: string
  readonly content?: string
  readonly ttl?: number
  readonly proxied?: boolean
  readonly priority?: number
  readonly comment?: string
  readonly tags?: readonly string[]
}

export interface DnsChange {
  readonly field: DnsField
  readonly label: string
  readonly before: string
  readonly after: string
}

const FIELD_LABELS: Readonly<Record<DnsField, string>> = {
  type: "Type",
  name: "Name",
  content: "Content",
  ttl: "TTL",
  proxied: "Proxy",
  priority: "Priority",
  comment: "Comment",
  tags: "Tags",
}

function contentOf(record: CloudflareDnsRecord): string {
  const content = record.content
  if (content !== undefined && content !== null && content !== "") return content
  if (record.data !== undefined) return JSON.stringify(record.data)
  return content ?? ""
}

export function dnsFactsOf(record: CloudflareDnsRecord): DnsRecordFacts {
  return {
    id: record.id,
    type: record.type,
    name: record.name,
    content: contentOf(record),
    ttl: record.ttl ?? null,
    proxied: record.proxied ?? null,
    priority: record.priority ?? null,
    comment: record.comment ?? null,
    tags: record.tags ?? [],
  }
}

export function dnsRecordData(record: CloudflareDnsRecord) {
  return {
    ...dnsFactsOf(record),
    ...(record.proxiable === undefined ? {} : { proxiable: record.proxiable }),
    ...(record.created_on === undefined ? {} : { createdAt: record.created_on }),
    ...(record.modified_on === undefined ? {} : { modifiedAt: record.modified_on }),
  }
}

export function dnsLine(record: DnsRecordFacts): string {
  const proxy =
    record.proxied === true ? "proxied" : record.proxied === false ? "DNS only" : "proxy unknown"
  const priority = record.priority === null ? "" : ` · priority ${record.priority}`
  const comment = record.comment === null ? "" : ` · comment ${oneLine(record.comment)}`
  return `- ${record.type} ${record.name} → ${oneLine(record.content)} · TTL ${record.ttl ?? "unknown"} · ${proxy}${priority}${comment} · id ${record.id}`
}

export function dnsDetailLines(record: DnsRecordFacts): string[] {
  const lines = [
    `- Id: ${record.id}`,
    `- Type: ${record.type}`,
    `- Name: ${record.name}`,
    `- Content: ${oneLine(record.content)}`,
    `- TTL: ${record.ttl ?? "unknown"}`,
    `- Proxy: ${record.proxied === true ? "proxied" : record.proxied === false ? "DNS only" : "unknown"}`,
  ]
  if (record.priority !== null) lines.push(`- Priority: ${record.priority}`)
  if (record.comment !== null) lines.push(`- Comment: ${oneLine(record.comment)}`)
  if (record.tags.length > 0) lines.push(`- Tags: ${record.tags.join(", ")}`)
  return lines
}

export function dnsCreateExistingLine(record: DnsRecordFacts): string {
  return `- ${record.id}: ${record.type} ${record.name} → ${oneLine(record.content)}`
}

export function dnsFieldLabel(field: DnsField): string {
  return FIELD_LABELS[field]
}

function dnsFieldValueOf(
  record: DnsRecordFacts,
  field: DnsField,
): string | number | boolean | null | readonly string[] {
  switch (field) {
    case "type":
      return record.type
    case "name":
      return record.name
    case "content":
      return record.content
    case "ttl":
      return record.ttl
    case "proxied":
      return record.proxied
    case "priority":
      return record.priority
    case "comment":
      return record.comment
    case "tags":
      return record.tags
  }
}

export function dnsFieldKey(record: DnsRecordFacts, field: DnsField): string {
  return JSON.stringify(dnsFieldValueOf(record, field))
}

export function dnsFieldText(record: DnsRecordFacts, field: DnsField): string {
  switch (field) {
    case "ttl":
      return record.ttl === null ? "unknown" : String(record.ttl)
    case "proxied":
      return record.proxied === true ? "proxied" : record.proxied === false ? "DNS only" : "unknown"
    case "priority":
      return record.priority === null ? "none" : String(record.priority)
    case "comment":
      return record.comment === null ? "none" : oneLine(record.comment)
    case "tags":
      return record.tags.length === 0 ? "none" : record.tags.join(", ")
    case "type":
    case "name":
    case "content":
      return oneLine(record[field])
  }
}

function dnsUpdateValue(change: DnsRecordChange, field: DnsField): string {
  switch (field) {
    case "type":
      return change.type ?? ""
    case "name":
      return oneLine(change.name ?? "")
    case "content":
      return oneLine(change.content ?? "")
    case "ttl":
      return change.ttl === undefined ? "" : String(change.ttl)
    case "proxied":
      return change.proxied === true ? "proxied" : change.proxied === false ? "DNS only" : ""
    case "priority":
      return change.priority === undefined ? "" : String(change.priority)
    case "comment":
      return oneLine(change.comment ?? "")
    case "tags":
      return change.tags === undefined || change.tags.length === 0 ? "none" : change.tags.join(", ")
  }
}

export function dnsChangedFields(change: DnsRecordChange): DnsField[] {
  return DNS_FIELDS.filter((field) => change[field] !== undefined)
}

export function dnsChanges(record: DnsRecordFacts, change: DnsRecordChange): DnsChange[] {
  return dnsChangedFields(change).map((field) => ({
    field,
    label: dnsFieldLabel(field),
    before: dnsFieldText(record, field),
    after: dnsUpdateValue(change, field),
  }))
}

export function dnsChangeFields(changes: readonly DnsChange[]): ConnectorPreviewField[] {
  return changes.map((change) => ({
    label: change.label,
    value: change.before === "" ? change.after : `${change.before} → ${change.after}`,
  }))
}

export function dnsFieldsChanged(
  shown: DnsRecordFacts,
  now: DnsRecordFacts,
  fields: readonly DnsField[],
): string[] {
  return fields.filter((field) => dnsFieldKey(shown, field) !== dnsFieldKey(now, field))
}

export function dnsFactsKey(records: readonly DnsRecordFacts[]): string {
  return JSON.stringify(
    [...records]
      .sort((left, right) => left.id.localeCompare(right.id))
      .map((record) => ({
        id: record.id,
        type: record.type,
        name: record.name,
        content: record.content,
        ttl: record.ttl,
        proxied: record.proxied,
        priority: record.priority,
        comment: record.comment,
        tags: record.tags,
      })),
  )
}

export function dnsExistingText(records: readonly DnsRecordFacts[]): string {
  if (records.length === 0) return "none"
  return records
    .map((record) => `${record.id}: ${record.type} ${record.name} → ${oneLine(record.content)}`)
    .join("; ")
}

export function dnsCreateExistingLines(records: readonly DnsRecordFacts[]): string[] {
  return records.map(dnsCreateExistingLine)
}
