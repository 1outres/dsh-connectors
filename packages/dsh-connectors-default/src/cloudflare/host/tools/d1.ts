import { json, oneLine } from "../../../mail/library"
import { accessOf } from "../access"
import {
  D1_SCHEMA_SQL,
  D1QuerySnapshotSchema,
  d1DatabaseData,
  d1DatabaseLine,
  d1ResultLines,
  d1SchemaLine,
  d1SchemaObjects,
} from "../model/d1"
import { accountIdOf, databaseIdOf, pageOf, paramsOf, perPageOf, sqlOf, textOf } from "../model/ids"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  DETAIL_RESULT_CHARS,
  fitText,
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

function d1InputOf(args: { readonly account_id: string; readonly database_id: string }) {
  return {
    accountId: accountIdOf(args.account_id),
    databaseId: databaseIdOf(args.database_id),
  }
}

function queryInputOf(args: {
  readonly account_id: string
  readonly database_id: string
  readonly sql: string
  readonly params?: readonly string[]
}) {
  return {
    ...d1InputOf(args),
    sql: sqlOf(args.sql),
    params: paramsOf(args.params),
  }
}

export function d1Tools(options: { readonly maxDownloadBytes: number }) {
  return [
    tool({
      name: "list_d1_databases",
      description: `List the D1 databases in a Cloudflare account. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        name: { type: "string", description: "Part of a database name to look for." },
        page: pageParameter,
        per_page: perPageParameter(1000, 100, 10),
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List D1 databases?",
        fields: [{ label: "Account", value: args.account_id }],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.d1Databases(
          accountIdOf(args.account_id),
          {
            page: pageOf(args.page),
            perPage: perPageOf(args.per_page, 10, 1000, 100),
            ...(args.name === undefined ? {} : { name: textOf(args.name, "name", 64) }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "D1 databases",
            result.items.map(d1DatabaseLine),
            "No D1 databases.",
            pageNote(result.info, result.items.length),
          ),
          data: { databases: result.items.map(d1DatabaseData), ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "get_d1_schema",
      description: `Read the schema of a D1 database: tables, indexes, views and triggers from sqlite_master. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        database_id: { type: "string", required: true, description: "The D1 database id." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this D1 database schema?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Database", value: args.database_id },
        ],
      }),
      async execute(args, run) {
        const input = d1InputOf(args)
        const client = accessOf(run).client
        const [database, results] = await Promise.all([
          client.d1Database(input.accountId, input.databaseId, run.signal),
          client.d1Query(
            input.accountId,
            input.databaseId,
            D1_SCHEMA_SQL,
            [],
            options.maxDownloadBytes,
            run.signal,
          ),
        ])
        const objects = d1SchemaObjects(results)
        return {
          text: untrustedText(
            "D1 database schema",
            objects.map(d1SchemaLine),
            "No schema objects.",
          ),
          data: { database: d1DatabaseData(database), objects },
        }
      },
    }),
    tool({
      name: "execute_d1_sql",
      description: `Run SQL on a D1 database. D1 has no read-only mode, so the owner is asked first, even for SELECT. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        database_id: { type: "string", required: true, description: "The D1 database id." },
        sql: { type: "string", required: true, description: "The SQL to run." },
        params: {
          type: "array",
          items: { type: "string" },
          description: "Values for ? placeholders, as text.",
        },
      },
      permission: ASK_PERMISSION,
      exclusive: "d1-write",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const input = queryInputOf(args)
        const database = await accessOf(run).client.d1Database(
          input.accountId,
          input.databaseId,
          run.signal,
        )
        return json({
          uuid: database.uuid,
          name: database.name,
          sql: input.sql,
          params: [...input.params],
        })
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(D1QuerySnapshotSchema, snapshot)
        return {
          title: "Run this SQL on D1?",
          fields: [
            { label: "Database", value: `${oneLine(shown.name)} (${shown.uuid})` },
            {
              label: "Parameters",
              value: shown.params.length === 0 ? "none" : shown.params.join(", "),
            },
            {
              label: "Note",
              value: "D1 has no read-only mode. This SQL may change data or schema.",
            },
          ],
          body: shown.sql,
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(D1QuerySnapshotSchema, run)
        const input = queryInputOf(args)
        const database = await accessOf(run).client.d1Database(
          input.accountId,
          input.databaseId,
          run.signal,
        )
        return database.uuid === shown.uuid && database.name === shown.name
          ? { proceed: true }
          : {
              proceed: false,
              reason: "the D1 database changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const shown = shownSnapshot(D1QuerySnapshotSchema, run)
        const input = queryInputOf(args)
        const results = await accessOf(run).client.d1Query(
          input.accountId,
          input.databaseId,
          input.sql,
          input.params,
          options.maxDownloadBytes,
          run.signal,
        )
        const lines = d1ResultLines(results)
        return {
          text:
            lines.length === 0
              ? "No results."
              : fitText(
                  "D1 SQL result",
                  lines.join("\n"),
                  DETAIL_RESULT_CHARS,
                  "ask for fewer rows with LIMIT or a smaller SELECT",
                ),
          data: json({
            database: { uuid: shown.uuid, name: shown.name },
            sql: shown.sql,
            params: shown.params,
            results,
          }),
        }
      },
    }),
  ] as const
}
