import type { ConnectorJson, ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { json, oneLine, untrusted } from "../../../mail/library"
import type { NotionAccess } from "../access"
import { accessOf } from "../access"
import { DOCUMENT_RESULT_CHARS, LIST_RESULT_CHARS, MAX_FILTER_PROPERTIES } from "../model/limits"
import {
  blockData,
  blockSummary,
  commentData,
  commentLine,
  dataSourceLine,
  dataSourceSummary,
  pageData,
  pageLine,
  pageSummary,
  pageTitle,
  parentOf,
  userData,
} from "../model/page"
import {
  propertyEntries,
  propertyItemText,
  propertySchemaData,
  propertySchemaLine,
} from "../model/properties"
import { richTextPlain } from "../model/rich-text"
import {
  fittedText,
  linesText,
  moreText,
  paginationData,
  propertyLine,
  snippet,
  truncate,
} from "../model/text"
import type { NotionSearchResult } from "../notion/answers"
import {
  blockParameter,
  offsetOf,
  pageOf,
  pageParameter,
  pageParameters,
  parseInput,
  schemaTool,
  tool,
  UNTRUSTED,
} from "./kit"

const SORT_SCHEMA = z.object({
  property: z.string().min(1).optional(),
  timestamp: z.enum(["created_time", "last_edited_time"]).optional(),
  direction: z.enum(["ascending", "descending"]),
})

const QUERY_ARGS = z.object({
  data_source_id: z.string().min(1),
  filter: z.record(z.string(), z.unknown()).optional(),
  sorts: z.array(SORT_SCHEMA).max(10).optional(),
  filter_properties: z
    .array(z.string().min(1))
    .max(MAX_FILTER_PROPERTIES - 1)
    .optional(),
  page_size: z.number().int().min(1).max(100).optional(),
  start_cursor: z.string().min(1).optional(),
  result_type: z.enum(["page", "data_source"]).optional(),
})

function resultLine(result: NotionSearchResult): string {
  return result.object === "page" ? pageLine(result) : dataSourceLine(result)
}

function resultSummary(result: NotionSearchResult): ConnectorJson {
  return result.object === "page" ? pageSummary(result) : dataSourceSummary(result)
}

function moreProperties(list: { readonly results: readonly NotionSearchResult[] }): string {
  return list.results
    .flatMap((result) => {
      if (result.object !== "page") return []
      const entries = propertyEntries(result.properties)
      return entries.length === 0
        ? []
        : [`  ${entries.map(({ name, text }) => `${name}=${snippet(text, 120)}`).join("; ")}`]
    })
    .join("\n")
}

export function readingTools(): ConnectorTool<NotionAccess, undefined>[] {
  return [
    tool({
      name: "search",
      description: `Search Notion pages and data sources by title. Results are newest first. Omit query to see all shared pages and data sources. ${UNTRUSTED}`,
      parameters: {
        query: { type: "string", description: "Words to find in the title." },
        object: {
          type: "string",
          enum: ["page", "data_source"],
          description: "Only pages or only data sources.",
        },
        in_trash: { type: "boolean", description: "Include items in the trash." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Search Notion?",
        fields: [
          ...(args.query === undefined ? [] : [{ label: "Query", value: args.query }]),
          ...(args.object === undefined ? [] : [{ label: "Kind", value: args.object }]),
        ],
      }),
      async execute(args, run) {
        const found = await accessOf(run).client.search(
          {
            ...(args.query === undefined ? {} : { query: args.query }),
            ...(args.object === undefined ? {} : { object: args.object }),
            ...(args.in_trash === undefined ? {} : { inTrash: args.in_trash }),
            ...pageOf(args),
          },
          run.signal,
        )
        const lines = found.results.map(resultLine)
        return {
          text: linesText(
            "Notion search results",
            lines.length === 0
              ? []
              : [...lines, moreText(found.has_more, found.next_cursor, "results")],
            "No pages or data sources found.",
          ),
          data: {
            results: found.results.map(resultSummary),
            pagination: paginationData(found),
          },
        }
      },
    }),
    tool({
      name: "get_page_markdown",
      description: `Read a Notion page or block subtree as Notion-flavored Markdown. Use page_id from search or another tool. A long text comes in parts; call again with the offset it gives. Unknown blocks come back with ids for another call. ${UNTRUSTED}`,
      parameters: {
        page_id: {
          ...pageParameter,
          description: "The page id, or a block id to read one subtree.",
        },
        offset: { type: "integer", description: "Start at this character of the text; default 0." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Notion page?",
        fields: [{ label: "Page", value: args.page_id }],
      }),
      async execute(args, run) {
        const id = args.page_id.trim()
        if (id === "") throw new Error("page_id must not be blank")
        const document = await accessOf(run).client.pageMarkdown(id, run.signal)
        const offset = offsetOf(args.offset)
        const unknown = document.unknown_block_ids
        const note =
          unknown.length === 0
            ? ""
            : `Notion could not load some blocks (truncated: ${document.truncated}). Call notion_get_page_markdown with one of these block ids as page_id: ${unknown.slice(0, 20).join(", ")}${unknown.length > 20 ? `, and ${unknown.length - 20} more` : ""}.`
        const fitted = fittedText(
          `Notion page ${id} markdown`,
          document.markdown,
          offset,
          note === "" ? DOCUMENT_RESULT_CHARS : DOCUMENT_RESULT_CHARS - note.length - 1,
          (next) => `call notion_get_page_markdown again with offset ${next}`,
        )
        return {
          text: note === "" ? fitted.text : `${fitted.text}\n${note}`,
          data: {
            id: document.id,
            offset,
            shown: fitted.shown,
            total: document.markdown.length,
            truncated: document.truncated,
            unknownBlockIds: document.unknown_block_ids,
          },
        }
      },
    }),
    tool({
      name: "get_page_properties",
      description: `Read a Notion page's title, link, parent, times, trash state and properties. Give property_id to read one property as a paginated property item. ${UNTRUSTED}`,
      parameters: {
        page_id: { ...pageParameter },
        property_id: { type: "string", description: "Read only this property item, by its id." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Notion page's properties?",
        fields: [{ label: "Page", value: args.page_id }],
      }),
      async execute(args, run) {
        const id = args.page_id.trim()
        if (id === "") throw new Error("page_id must not be blank")
        const access = accessOf(run)
        if (args.property_id !== undefined) {
          const propertyId = args.property_id.trim()
          if (propertyId === "") throw new Error("property_id must not be blank")
          const page = pageOf(args)
          const item = await access.client.pageProperty(
            id,
            propertyId,
            page.pageSize,
            page.startCursor,
            run.signal,
          )
          const record = item as {
            readonly results?: readonly unknown[]
            readonly next_cursor?: string | null
            readonly has_more?: boolean
          }
          const text = propertyItemText(item)
          return {
            text:
              text === ""
                ? `No value for property ${propertyId}.`
                : untrusted(`Notion property ${propertyId}`, truncate(text, LIST_RESULT_CHARS)),
            data: {
              pageId: id,
              propertyId,
              ...(record.has_more === undefined ? {} : { hasMore: record.has_more }),
              ...(record.next_cursor === undefined ? {} : { nextCursor: record.next_cursor }),
            },
          }
        }
        const page = await access.client.page(id, run.signal)
        const lines = propertyEntries(page.properties).map(({ name, text }) =>
          propertyLine(name, text),
        )
        const header = [
          `Page ${page.id}: ${pageTitle(page) || "(untitled)"}`,
          `Link: ${page.url}`,
          `Parent: ${parentOf(page.parent).type} ${parentOf(page.parent).id ?? ""}`,
          `Created: ${page.created_time}`,
          `In trash: ${page.in_trash}`,
          `Edited: ${page.last_edited_time}`,
        ].join("\n")
        return {
          text: untrusted(
            "Notion page properties",
            lines.length === 0 ? `${header}\nNo properties.` : `${header}\n${lines.join("\n")}`,
          ),
          data: pageData(page),
        }
      },
    }),
    tool({
      name: "list_blocks",
      description: `List the direct child blocks of a Notion page or block. Each block gives its id, type, short text and whether it has children. Read children with their block id. ${UNTRUSTED}`,
      parameters: { block_id: { ...blockParameter }, ...pageParameters },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read blocks in Notion?",
        fields: [{ label: "Block", value: args.block_id }],
      }),
      async execute(args, run) {
        const id = args.block_id.trim()
        if (id === "") throw new Error("block_id must not be blank")
        const page = pageOf(args)
        const found = await accessOf(run).client.blockChildren(
          id,
          page.pageSize,
          page.startCursor,
          run.signal,
        )
        const lines = found.results.map(
          (block) =>
            `- ${block.id} · ${block.has_children ? "has children · " : ""}${block.in_trash ? "in trash · " : ""}${blockSummary(block)}`,
        )
        return {
          text:
            lines.length === 0
              ? "No blocks."
              : `${untrusted("Notion blocks", [...lines, moreText(found.has_more, found.next_cursor, "blocks")].join("\n"))}`,
          data: { blocks: found.results.map(blockData), pagination: paginationData(found) },
        }
      },
    }),
    tool({
      name: "get_database",
      description:
        "Read a Notion database container: its title and the data sources it holds. Use a data source id for queries and new pages.",
      parameters: {
        database_id: { type: "string", required: true, description: "The database id." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Notion database?",
        fields: [{ label: "Database", value: args.database_id }],
      }),
      async execute(args, run) {
        const db = await accessOf(run).client.database(args.database_id.trim(), run.signal)
        const title = richTextPlain(db.title)
        const lines = db.data_sources.map(
          (source) =>
            `- data_source ${source.id}: ${oneLine(source.name ?? richTextPlain(source.title ?? []))}`,
        )
        return {
          text: `${untrusted("Notion database", [`Database ${db.id}: ${title || "(untitled)"}`, ...lines].join("\n"))}`,
          data: {
            id: db.id,
            title,
            parent: parentOf(db.parent),
            dataSources: db.data_sources.map((source) => ({
              id: source.id,
              name: source.name ?? null,
            })),
          },
        }
      },
    }),
    tool({
      name: "get_data_source",
      description: `Read a Notion data source: its title, parent and property schema. Use the property names and ids here to make filters and page properties. ${UNTRUSTED}`,
      parameters: {
        data_source_id: { type: "string", required: true, description: "The data source id." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Notion data source?",
        fields: [{ label: "Data source", value: args.data_source_id }],
      }),
      async execute(args, run) {
        const source = await accessOf(run).client.dataSource(args.data_source_id.trim(), run.signal)
        const lines = Object.entries(source.properties).map(([name, property]) =>
          propertySchemaLine(name, property),
        )
        return {
          text: untrusted(
            "Notion data source",
            [
              `Data source ${source.id}: ${richTextPlain(source.title)}`,
              `Edited: ${source.last_edited_time}`,
              ...lines,
            ].join("\n"),
          ),
          data: {
            ...dataSourceSummary(source),
            properties: Object.fromEntries(
              Object.entries(source.properties).map(([name, property]) => [
                name,
                propertySchemaData(property),
              ]),
            ),
          },
        }
      },
    }),
    schemaTool({
      name: "query_data_source",
      description: `Query a Notion data source with Notion's filter and sorts JSON. Use names or ids from notion_get_data_source. Without filter_properties, Notion returns only titles. ${UNTRUSTED}`,
      inputSchema: {
        type: "object",
        properties: {
          data_source_id: { type: "string", description: "The data source id." },
          filter: { type: "object", description: "A Notion filter object." },
          sorts: { type: "array", items: { type: "object" }, description: "Notion sort objects." },
          filter_properties: {
            type: "array",
            items: { type: "string" },
            description: "Property names or ids to return.",
          },
          page_size: { type: "integer", description: "1 to 100; default 25." },
          start_cursor: { type: "string", description: "The cursor Notion returned." },
          result_type: {
            type: "string",
            enum: ["page", "data_source"],
            description: "Only pages or only data sources.",
          },
        },
        required: ["data_source_id"],
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args, _snapshot) => ({
        title: "Query this Notion data source?",
        fields: [
          {
            label: "Data source",
            value: typeof args.data_source_id === "string" ? args.data_source_id : "",
          },
          ...(args.filter === undefined
            ? []
            : [{ label: "Filter", value: truncate(JSON.stringify(args.filter), 200) }]),
        ],
      }),
      async execute(rawArgs, run) {
        const args = parseInput(QUERY_ARGS, rawArgs, "notion_query_data_source")
        const page = pageOf(args)
        const found = await accessOf(run).client.queryDataSource(
          args.data_source_id.trim(),
          {
            ...(args.filter === undefined ? {} : { filter: json(args.filter) }),
            ...(args.sorts === undefined ? {} : { sorts: args.sorts }),
            ...(args.filter_properties === undefined
              ? {}
              : { filterProperties: args.filter_properties }),
            pageSize: page.pageSize,
            ...(page.startCursor === undefined ? {} : { startCursor: page.startCursor }),
            ...(args.result_type === undefined ? {} : { resultType: args.result_type }),
          },
          run.signal,
        )
        const lines = found.results.map((result) => {
          const line = resultLine(result)
          const properties = moreProperties({ results: [result] })
          return properties === "" ? line : `${line}\n${properties}`
        })
        const incomplete =
          found.request_status?.type === "incomplete"
            ? "Notion stopped at the query result limit; narrow the filter or split the query."
            : undefined
        const all = [
          ...lines,
          ...(incomplete === undefined ? [] : [incomplete]),
          ...(lines.length === 0 ? [] : [moreText(found.has_more, found.next_cursor, "rows")]),
        ]
        return {
          text:
            lines.length === 0
              ? "No rows found."
              : untrusted("Notion query results", all.join("\n")),
          data: {
            results: found.results.map(resultSummary),
            pagination: paginationData(found),
            ...(incomplete === undefined ? {} : { incomplete }),
          },
        }
      },
    }),
    tool({
      name: "list_comments",
      description: `Read unresolved Notion comments on a page or block, oldest first. ${UNTRUSTED}`,
      parameters: { block_id: { ...blockParameter }, ...pageParameters },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read comments in Notion?",
        fields: [{ label: "Page or block", value: args.block_id }],
      }),
      async execute(args, run) {
        const page = pageOf(args)
        const found = await accessOf(run).client.comments(
          args.block_id.trim(),
          page.pageSize,
          page.startCursor,
          run.signal,
        )
        const lines = found.results.map(commentLine)
        return {
          text:
            lines.length === 0
              ? "No comments."
              : untrusted(
                  "Notion comments",
                  [...lines, moreText(found.has_more, found.next_cursor, "comments")].join("\n"),
                ),
          data: { comments: found.results.map(commentData), pagination: paginationData(found) },
        }
      },
    }),
    tool({
      name: "list_users",
      description: `List the users in this Notion workspace. Guests, custom agents and permission groups are not included. ${UNTRUSTED}`,
      parameters: { ...pageParameters },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: () => ({ title: "List Notion users?", fields: [] }),
      async execute(args, run) {
        const page = pageOf(args)
        const found = await accessOf(run).client.users(page.pageSize, page.startCursor, run.signal)
        const lines = found.results.map(
          (user) =>
            `- ${user.id} · ${user.type} · ${oneLine(user.name ?? user.person?.email ?? user.id)}`,
        )
        return {
          text:
            lines.length === 0
              ? "No users."
              : untrusted(
                  "Notion users",
                  [...lines, moreText(found.has_more, found.next_cursor, "users")].join("\n"),
                ),
          data: { users: found.results.map(userData), pagination: paginationData(found) },
        }
      },
    }),
  ]
}
