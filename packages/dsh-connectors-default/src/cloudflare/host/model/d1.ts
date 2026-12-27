import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { json, oneLine, sizeLabel } from "../../../mail/library"
import type { CloudflareD1Database, CloudflareD1QueryResult } from "../cloudflare/answers"

const SchemaRowSchema = z.object({
  type: z.string(),
  name: z.string(),
  tbl_name: z.string().optional(),
  sql: z.string().nullable().optional(),
})

export const D1SchemaObjectSchema = z.object({
  type: z.string(),
  name: z.string(),
  table: z.string().nullable(),
  sql: z.string().nullable(),
})

export type D1SchemaObject = z.infer<typeof D1SchemaObjectSchema>

export const D1QuerySnapshotSchema = z.object({
  uuid: z.string(),
  name: z.string(),
  sql: z.string(),
  params: z.array(z.string()),
})

export function d1DatabaseData(database: CloudflareD1Database): ConnectorJson {
  return json({
    uuid: database.uuid,
    name: database.name,
    ...(database.file_size === undefined ? {} : { fileSize: database.file_size }),
    ...(database.created_at === undefined ? {} : { createdAt: database.created_at }),
    ...(database.jurisdiction === undefined ? {} : { jurisdiction: database.jurisdiction }),
    ...(database.version === undefined ? {} : { version: database.version }),
  })
}

export function d1DatabaseLine(database: CloudflareD1Database): string {
  const parts = [database.name, database.uuid]
  if (database.jurisdiction !== undefined && database.jurisdiction !== null)
    parts.push(database.jurisdiction)
  if (database.file_size !== undefined) parts.push(sizeLabel(database.file_size))
  return `- ${parts.join(" · ")}`
}

export function d1SchemaObjects(results: readonly CloudflareD1QueryResult[]): D1SchemaObject[] {
  const rows = results.flatMap((result) => result.results)
  return rows.flatMap((row) => {
    const parsed = SchemaRowSchema.safeParse(row)
    if (!parsed.success) return []
    return [
      {
        type: parsed.data.type,
        name: parsed.data.name,
        table: parsed.data.tbl_name ?? null,
        sql: parsed.data.sql ?? null,
      },
    ]
  })
}

export function d1SchemaLine(object: D1SchemaObject): string {
  const table = object.table === null || object.table === object.name ? "" : ` on ${object.table}`
  const sql =
    object.sql === null
      ? ""
      : ` · ${oneLine(object.sql).length > 200 ? `${oneLine(object.sql).slice(0, 197)}...` : oneLine(object.sql)}`
  return `- ${object.type} ${object.name}${table}${sql}`
}

export function d1ResultLines(results: readonly CloudflareD1QueryResult[]): string[] {
  const lines: string[] = []
  results.forEach((result, index) => {
    const status = result.success ? "ok" : "failed"
    lines.push(`- Statement ${index + 1}: ${status} · ${result.results.length} rows`)
    if (result.meta !== undefined) {
      const changes = result.meta.changes
      const rowsWritten = result.meta.rows_written
      if (typeof changes === "number" && changes > 0) lines.push(`  changes: ${changes}`)
      if (typeof rowsWritten === "number" && rowsWritten > 0)
        lines.push(`  rows written: ${rowsWritten}`)
    }
    for (const row of result.results) lines.push(`  ${oneLine(JSON.stringify(row))}`)
  })
  return lines
}

export const D1_SCHEMA_SQL =
  "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
