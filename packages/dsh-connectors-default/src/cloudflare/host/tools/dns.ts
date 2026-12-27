import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { json, oneLine } from "../../../mail/library"
import { accessOf } from "../access"
import {
  DnsCreateSnapshotSchema,
  type DnsRecordChange,
  DnsRecordSnapshotSchema,
  dnsChangedFields,
  dnsChangeFields,
  dnsChanges,
  dnsDetailLines,
  dnsExistingText,
  dnsFactsKey,
  dnsFactsOf,
  dnsFieldsChanged,
  dnsLine,
  dnsRecordData,
} from "../model/dns"
import {
  commentsOf,
  DNS_TYPES,
  dnsTypeOf,
  nameOf,
  pageOf,
  perPageOf,
  priorityOf,
  recordIdOf,
  tagsOf,
  textOf,
  ttlOf,
  zoneIdOf,
} from "../model/ids"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  DETAIL_RESULT_CHARS,
  LIST_RESULT_CHARS,
  pageData,
  pageNote,
  untrustedText,
} from "../model/text"
import {
  ASK_PERMISSION,
  pageParameter,
  perPageParameter,
  READ_PERMISSION,
  tool,
  UNTRUSTED,
} from "./kit"

const DNS_CONTENT_MAX = 10_000

function createInputOf(args: {
  readonly type: string
  readonly name: string
  readonly content: string
  readonly ttl?: number
  readonly proxied?: boolean
  readonly priority?: number
  readonly comment?: string
  readonly tags?: readonly string[]
}) {
  const type = dnsTypeOf(args.type)
  const name = nameOf(args.name, "name")
  const content = textOf(args.content, "content", DNS_CONTENT_MAX)
  const ttl = args.ttl === undefined ? undefined : ttlOf(args.ttl)
  const priority = args.priority === undefined ? undefined : priorityOf(args.priority)
  const comment = args.comment === undefined ? undefined : commentsOf(args.comment)
  const tags = args.tags === undefined ? undefined : tagsOf(args.tags)
  return {
    type,
    name,
    content,
    ttl,
    proxied: args.proxied,
    priority,
    comment,
    tags,
    body: json({
      type,
      name,
      content,
      ...(ttl === undefined ? {} : { ttl }),
      ...(args.proxied === undefined ? {} : { proxied: args.proxied }),
      ...(priority === undefined ? {} : { priority }),
      ...(comment === undefined ? {} : { comment }),
      ...(tags === undefined ? {} : { tags: [...tags] }),
    }),
  }
}

function updateInputOf(args: {
  readonly type?: string
  readonly name?: string
  readonly content?: string
  readonly ttl?: number
  readonly proxied?: boolean
  readonly priority?: number
  readonly comment?: string
  readonly tags?: readonly string[]
}) {
  const change: DnsRecordChange = {
    ...(args.type === undefined ? {} : { type: dnsTypeOf(args.type) }),
    ...(args.name === undefined ? {} : { name: nameOf(args.name, "name") }),
    ...(args.content === undefined
      ? {}
      : { content: textOf(args.content, "content", DNS_CONTENT_MAX) }),
    ...(args.ttl === undefined ? {} : { ttl: ttlOf(args.ttl) }),
    ...(args.proxied === undefined ? {} : { proxied: args.proxied }),
    ...(args.priority === undefined ? {} : { priority: priorityOf(args.priority) }),
    ...(args.comment === undefined ? {} : { comment: commentsOf(args.comment) }),
    ...(args.tags === undefined ? {} : { tags: tagsOf(args.tags) }),
  }
  if (dnsChangedFields(change).length === 0)
    throw new Error("give at least one DNS record field to change")
  return { change, body: json(change) }
}

function createPreviewFields(
  args: {
    readonly type: string
    readonly name: string
    readonly content: string
    readonly ttl?: number
    readonly proxied?: boolean
    readonly priority?: number
    readonly comment?: string
    readonly tags?: readonly string[]
  },
  snapshot: ConnectorJson | undefined,
) {
  const shown = snapshotOf(DnsCreateSnapshotSchema, snapshot)
  const fields = [
    { label: "Zone", value: oneLine(shown.zoneName) },
    { label: "Type", value: dnsTypeOf(args.type) },
    { label: "Name", value: oneLine(args.name) },
    { label: "Content", value: oneLine(args.content) },
    { label: "TTL", value: args.ttl === undefined ? "automatic (default)" : String(args.ttl) },
    {
      label: "Proxy",
      value: args.proxied === undefined ? "not set" : args.proxied ? "proxied" : "DNS only",
    },
  ]
  if (args.priority !== undefined) fields.push({ label: "Priority", value: String(args.priority) })
  if (args.comment !== undefined)
    fields.push({ label: "Comment", value: oneLine(args.comment) || "none" })
  if (args.tags !== undefined)
    fields.push({ label: "Tags", value: args.tags.length === 0 ? "none" : args.tags.join(", ") })
  fields.push({ label: "Existing records", value: dnsExistingText(shown.existing) })
  return { title: "Create this DNS record?", fields }
}

function recordPreviewFields(
  zoneName: string,
  record: ReturnType<typeof dnsFactsOf>,
  title: string,
) {
  return {
    title,
    fields: [
      { label: "Zone", value: oneLine(zoneName) },
      { label: "Record", value: record.id },
      { label: "Type", value: record.type },
      { label: "Name", value: oneLine(record.name) },
      { label: "Content", value: oneLine(record.content) },
      { label: "TTL", value: record.ttl === null ? "automatic" : String(record.ttl) },
      {
        label: "Proxy",
        value:
          record.proxied === true ? "proxied" : record.proxied === false ? "DNS only" : "unknown",
      },
      ...(record.priority === null ? [] : [{ label: "Priority", value: String(record.priority) }]),
      ...(record.comment === null ? [] : [{ label: "Comment", value: oneLine(record.comment) }]),
      ...(record.tags.length === 0 ? [] : [{ label: "Tags", value: record.tags.join(", ") }]),
    ],
  }
}

export function dnsTools() {
  return [
    tool({
      name: "list_dns_records",
      description: `List the DNS records of a zone. Filter by type, name, content, proxy state or comment. ${UNTRUSTED}`,
      parameters: {
        zone_id: { type: "string", required: true, description: "The zone id." },
        type: { type: "string", enum: [...DNS_TYPES], description: "A DNS record type." },
        name: { type: "string", description: "A DNS record name." },
        content: { type: "string", description: "The exact content of a record." },
        proxied: { type: "boolean", description: "Only proxied or only DNS-only records." },
        comment: { type: "string", description: "The exact comment of a record." },
        page: pageParameter,
        per_page: perPageParameter(500, 100),
        order: { type: "string", description: "A field to sort by, such as name, type or ttl." },
        direction: { type: "string", enum: ["asc", "desc"], description: "Sort direction." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List DNS records?",
        fields: [{ label: "Zone", value: args.zone_id }],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.dnsRecords(
          zoneIdOf(args.zone_id),
          {
            page: pageOf(args.page),
            perPage: perPageOf(args.per_page, 1, 500, 100),
            ...(args.type === undefined ? {} : { type: dnsTypeOf(args.type) }),
            ...(args.name === undefined ? {} : { name: nameOf(args.name, "name") }),
            ...(args.content === undefined
              ? {}
              : { content: textOf(args.content, "content", DNS_CONTENT_MAX) }),
            ...(args.proxied === undefined ? {} : { proxied: args.proxied }),
            ...(args.comment === undefined ? {} : { comment: commentsOf(args.comment) }),
            ...(args.order === undefined ? {} : { order: textOf(args.order, "order", 64) }),
            ...(args.direction === undefined ? {} : { direction: args.direction }),
          },
          run.signal,
        )
        const records = result.items.map(dnsRecordData)
        return {
          text: untrustedText(
            "DNS records",
            result.items.map((record) => dnsLine(dnsFactsOf(record))),
            "No DNS records.",
            pageNote(result.info, result.items.length),
          ),
          data: { records, ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "get_dns_record",
      description: `Read one DNS record of a zone. ${UNTRUSTED}`,
      parameters: {
        zone_id: { type: "string", required: true, description: "The zone id." },
        record_id: { type: "string", required: true, description: "The DNS record id." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this DNS record?",
        fields: [
          { label: "Zone", value: args.zone_id },
          { label: "Record", value: args.record_id },
        ],
      }),
      async execute(args, run) {
        const record = await accessOf(run).client.dnsRecord(
          zoneIdOf(args.zone_id),
          recordIdOf(args.record_id),
          run.signal,
        )
        return {
          text: untrustedText(
            "DNS record",
            dnsDetailLines(dnsFactsOf(record)),
            "The DNS record was not found.",
          ),
          data: dnsRecordData(record),
        }
      },
    }),
    tool({
      name: "create_dns_record",
      description: `Create a DNS record. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        zone_id: { type: "string", required: true, description: "The zone id." },
        type: {
          type: "string",
          required: true,
          enum: [...DNS_TYPES],
          description: "The record type.",
        },
        name: { type: "string", required: true, description: "The full record name." },
        content: { type: "string", required: true, description: "The record content." },
        ttl: { type: "integer", description: "TTL in seconds, or 1 for automatic." },
        proxied: { type: "boolean", description: "Whether the record is proxied by Cloudflare." },
        priority: { type: "integer", description: "The priority for MX and URI records." },
        comment: { type: "string", description: "A comment about the record." },
        tags: { type: "array", items: { type: "string" }, description: "Tags for the record." },
      },
      permission: ASK_PERMISSION,
      exclusive: "dns-write",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const input = createInputOf(args)
        const client = accessOf(run).client
        const zoneId = zoneIdOf(args.zone_id)
        const [zone, existing] = await Promise.all([
          client.zone(zoneId, run.signal),
          client.dnsRecords(zoneId, { page: 1, perPage: 10, name: input.name }, run.signal),
        ])
        return json({
          zoneName: zone.name,
          existing: existing.items.map(dnsFactsOf),
        })
      },
      preview: (args, snapshot) => createPreviewFields(args, snapshot),
      async recheck(args, run) {
        const shown = shownSnapshot(DnsCreateSnapshotSchema, run)
        const input = createInputOf(args)
        const current = await accessOf(run).client.dnsRecords(
          zoneIdOf(args.zone_id),
          { page: 1, perPage: 10, name: input.name },
          run.signal,
        )
        const unchanged =
          dnsFactsKey(shown.existing) ===
          dnsFactsKey(current.items.map((record) => dnsFactsOf(record)))
        return unchanged
          ? { proceed: true }
          : {
              proceed: false,
              reason:
                "the records with this name changed since they were shown for approval; read them again",
            }
      },
      async execute(args, run) {
        const input = createInputOf(args)
        const record = await accessOf(run).client.createDnsRecord(
          zoneIdOf(args.zone_id),
          input.body,
          run.signal,
        )
        return {
          text: untrustedText(
            "DNS record created",
            dnsDetailLines(dnsFactsOf(record)),
            "Nothing was created.",
          ),
          data: dnsRecordData(record),
        }
      },
    }),
    tool({
      name: "update_dns_record",
      description: `Change the DNS record fields you give. Fields you leave out do not change. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        zone_id: { type: "string", required: true, description: "The zone id." },
        record_id: { type: "string", required: true, description: "The DNS record id." },
        type: { type: "string", enum: [...DNS_TYPES], description: "A new record type." },
        name: { type: "string", description: "A new record name." },
        content: { type: "string", description: "New record content." },
        ttl: { type: "integer", description: "TTL in seconds, or 1 for automatic." },
        proxied: { type: "boolean", description: "Whether the record is proxied by Cloudflare." },
        priority: { type: "integer", description: "The priority for MX and URI records." },
        comment: { type: "string", description: "A new comment; an empty text clears it." },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "New tags; an empty list clears them.",
        },
      },
      permission: ASK_PERMISSION,
      exclusive: "dns-write",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        updateInputOf(args)
        const client = accessOf(run).client
        const zoneId = zoneIdOf(args.zone_id)
        const [zone, record] = await Promise.all([
          client.zone(zoneId, run.signal),
          client.dnsRecord(zoneId, recordIdOf(args.record_id), run.signal),
        ])
        return json({ zoneName: zone.name, record: dnsFactsOf(record) })
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(DnsRecordSnapshotSchema, snapshot)
        const change = updateInputOf(args).change
        const fields = [
          { label: "Zone", value: oneLine(shown.zoneName) },
          { label: "Record", value: shown.record.id },
          ...dnsChangeFields(dnsChanges(shown.record, change)),
        ]
        if (dnsChangedFields(change).includes("proxied")) {
          fields.push({
            label: "Note",
            value: "Changing the proxy setting changes whether traffic goes through Cloudflare.",
          })
        }
        return { title: "Change this DNS record?", fields }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(DnsRecordSnapshotSchema, run)
        const change = updateInputOf(args).change
        const record = await accessOf(run).client.dnsRecord(
          zoneIdOf(args.zone_id),
          recordIdOf(args.record_id),
          run.signal,
        )
        const changed = dnsFieldsChanged(shown.record, dnsFactsOf(record), dnsChangedFields(change))
        return changed.length === 0
          ? { proceed: true }
          : {
              proceed: false,
              reason: `the DNS record changed since it was shown for approval (${changed.join(", ")}); read it again`,
            }
      },
      async execute(args, run) {
        const input = updateInputOf(args)
        const record = await accessOf(run).client.updateDnsRecord(
          zoneIdOf(args.zone_id),
          recordIdOf(args.record_id),
          input.body,
          run.signal,
        )
        return {
          text: untrustedText(
            "DNS record changed",
            dnsDetailLines(dnsFactsOf(record)),
            "Nothing was changed.",
          ),
          data: dnsRecordData(record),
        }
      },
    }),
    tool({
      name: "delete_dns_record",
      description: `Delete a DNS record. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        zone_id: { type: "string", required: true, description: "The zone id." },
        record_id: { type: "string", required: true, description: "The DNS record id." },
      },
      permission: ASK_PERMISSION,
      exclusive: "dns-write",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const client = accessOf(run).client
        const zoneId = zoneIdOf(args.zone_id)
        const [zone, record] = await Promise.all([
          client.zone(zoneId, run.signal),
          client.dnsRecord(zoneId, recordIdOf(args.record_id), run.signal),
        ])
        return json({ zoneName: zone.name, record: dnsFactsOf(record) })
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(DnsRecordSnapshotSchema, snapshot)
        return recordPreviewFields(shown.zoneName, shown.record, "Delete this DNS record?")
      },
      async recheck(args, run) {
        const shown = shownSnapshot(DnsRecordSnapshotSchema, run)
        const record = await accessOf(run).client.dnsRecord(
          zoneIdOf(args.zone_id),
          recordIdOf(args.record_id),
          run.signal,
        )
        return dnsFactsKey([shown.record]) === dnsFactsKey([dnsFactsOf(record)])
          ? { proceed: true }
          : {
              proceed: false,
              reason: "the DNS record changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const shown = shownSnapshot(DnsRecordSnapshotSchema, run)
        await accessOf(run).client.deleteDnsRecord(
          zoneIdOf(args.zone_id),
          recordIdOf(args.record_id),
          run.signal,
        )
        return {
          text: untrustedText(
            "DNS record deleted",
            dnsDetailLines(shown.record),
            "Nothing was deleted.",
          ),
          data: { ...shown.record, zone: shown.zoneName },
        }
      },
    }),
  ] as const
}
