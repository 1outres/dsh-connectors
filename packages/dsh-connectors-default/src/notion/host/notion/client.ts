import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import type { z } from "zod"
import { json } from "../../../mail/library"
import { MAX_FILTER_PROPERTIES } from "../model/limits"
import {
  BlockListSchema,
  BlockSchema,
  CommentListSchema,
  CommentSchema,
  DatabaseSchema,
  DataSourceQueryListSchema,
  DataSourceSchema,
  type NotionBlock,
  type NotionComment,
  type NotionDatabase,
  type NotionDataSource,
  type NotionPage,
  type NotionPageMarkdown,
  type NotionPropertyItem,
  type NotionSearchResult,
  type NotionUser,
  PageListSchema,
  PageMarkdownSchema,
  PageSchema,
  PropertyItemSchema,
  SearchListSchema,
  UserListSchema,
  UserSchema,
} from "./answers"
import type { NotionApi, NotionHttpMethod } from "./api"
import { NotionError } from "./failure"

export interface PageList {
  readonly results: readonly NotionPage[]
  readonly next_cursor: string | null
  readonly has_more: boolean
  readonly request_status?: { readonly type: string; readonly incomplete_reason?: string }
}

export interface SearchList {
  readonly results: readonly NotionSearchResult[]
  readonly next_cursor: string | null
  readonly has_more: boolean
  readonly request_status?: { readonly type: string; readonly incomplete_reason?: string }
}

export interface ResultList<T> {
  readonly results: readonly T[]
  readonly next_cursor: string | null
  readonly has_more: boolean
  readonly request_status?: { readonly type: string; readonly incomplete_reason?: string }
}

export interface NotionSearchRequest {
  readonly query?: string
  readonly object?: "page" | "data_source"
  readonly inTrash?: boolean
  readonly pageSize: number
  readonly startCursor?: string
}

export interface NotionSort {
  readonly property?: string
  readonly timestamp?: "created_time" | "last_edited_time"
  readonly direction: "ascending" | "descending"
}

export interface NotionQueryRequest {
  readonly filter?: ConnectorJson
  readonly sorts?: readonly NotionSort[]
  readonly filterProperties?: readonly string[]
  readonly pageSize: number
  readonly startCursor?: string
  readonly resultType?: "page" | "data_source"
}

export type PageMarkdownUpdate =
  | {
      readonly kind: "insert"
      readonly markdown: string
      readonly position:
        | { readonly type: "end" }
        | { readonly type: "start" }
        | { readonly type: "after_content" | "before_content"; readonly anchor: string }
    }
  | {
      readonly kind: "update"
      readonly edits: readonly {
        readonly old_str: string
        readonly new_str: string
        readonly replace_all_matches?: boolean
      }[]
      readonly allowDeletingContent?: boolean
    }

export interface NotionCreatePageRequest {
  readonly parent: { readonly page_id: string } | { readonly data_source_id: string }
  readonly properties?: ConnectorJson
  readonly markdown?: string
}

export interface NotionUpdatePageRequest {
  readonly properties?: ConnectorJson
  readonly inTrash?: boolean
}

export interface NotionCreateCommentRequest {
  readonly parent?: { readonly page_id: string } | { readonly block_id: string }
  readonly discussionId?: string
  readonly markdown: string
}

export interface NotionClient {
  me(signal: AbortSignal): Promise<NotionUser>
  search(request: NotionSearchRequest, signal: AbortSignal): Promise<SearchList>
  searchPages(request: NotionSearchRequest, signal: AbortSignal): Promise<PageList>
  page(id: string, signal: AbortSignal): Promise<NotionPage>
  pageMarkdown(id: string, signal: AbortSignal): Promise<NotionPageMarkdown>
  pageProperty(
    pageId: string,
    propertyId: string,
    pageSize: number,
    startCursor: string | undefined,
    signal: AbortSignal,
  ): Promise<NotionPropertyItem>
  block(id: string, signal: AbortSignal): Promise<NotionBlock>
  blockChildren(
    id: string,
    pageSize: number,
    startCursor: string | undefined,
    signal: AbortSignal,
  ): Promise<ResultList<NotionBlock>>
  database(id: string, signal: AbortSignal): Promise<NotionDatabase>
  dataSource(id: string, signal: AbortSignal): Promise<NotionDataSource>
  queryDataSource(
    id: string,
    request: NotionQueryRequest,
    signal: AbortSignal,
  ): Promise<ResultList<NotionSearchResult>>
  comments(
    blockId: string,
    pageSize: number,
    startCursor: string | undefined,
    signal: AbortSignal,
  ): Promise<ResultList<NotionComment>>
  users(
    pageSize: number,
    startCursor: string | undefined,
    signal: AbortSignal,
  ): Promise<ResultList<NotionUser>>
  createPage(request: NotionCreatePageRequest, signal: AbortSignal): Promise<NotionPage>
  updatePage(id: string, request: NotionUpdatePageRequest, signal: AbortSignal): Promise<NotionPage>
  updatePageMarkdown(
    id: string,
    request: PageMarkdownUpdate,
    signal: AbortSignal,
  ): Promise<NotionPageMarkdown>
  updateBlock(id: string, body: ConnectorJson, signal: AbortSignal): Promise<NotionBlock>
  deleteBlock(id: string, signal: AbortSignal): Promise<NotionBlock>
  createComment(request: NotionCreateCommentRequest, signal: AbortSignal): Promise<NotionComment>
}

const encoded = (id: string) => encodeURIComponent(id)

const optional = (key: string, value: string | undefined) =>
  value === undefined ? {} : { [key]: value }

function parse<S extends z.ZodType>(schema: S, value: unknown, method: string): z.infer<S> {
  const result = schema.safeParse(value)
  if (!result.success) {
    const problem = result.error.issues
      .map((issue) => `${issue.path.join(".") || "answer"}: ${issue.message}`)
      .join("; ")
    throw new NotionError({ kind: "unexpected", method, problem })
  }
  return result.data
}

export function createNotionClient(api: NotionApi): NotionClient {
  const call = (
    method: NotionHttpMethod,
    path: string,
    query: Readonly<Record<string, string>> | undefined,
    body: ConnectorJson | undefined,
    signal: AbortSignal,
  ) =>
    api.request(
      method,
      path,
      { ...(query === undefined ? {} : { query }), ...(body === undefined ? {} : { body }) },
      signal,
    )

  const queryOnce = async (
    id: string,
    request: NotionQueryRequest,
    filterProperties: readonly string[],
    signal: AbortSignal,
  ) => {
    const query =
      filterProperties.length === 0 ? undefined : { filter_properties: filterProperties[0] ?? "" }
    const body = json({
      ...(request.filter === undefined ? {} : { filter: request.filter }),
      ...(request.sorts === undefined ? {} : { sorts: request.sorts }),
      page_size: request.pageSize,
      ...optional("start_cursor", request.startCursor),
      ...(request.resultType === undefined ? {} : { result_type: request.resultType }),
    })
    const answer = await call("POST", `/v1/data_sources/${encoded(id)}/query`, query, body, signal)
    return parse(DataSourceQueryListSchema, answer, "POST /v1/data_sources/query")
  }

  return {
    async me(signal) {
      return parse(
        UserSchema,
        await call("GET", "/v1/users/me", undefined, undefined, signal),
        "GET /v1/users/me",
      )
    },
    async search(request, signal) {
      const filter: Record<string, ConnectorJson> = {}
      if (request.object !== undefined) {
        filter.property = "object"
        filter.value = request.object
      }
      if (request.inTrash !== undefined) filter.in_trash = request.inTrash
      const body = json({
        ...(request.query === undefined ? {} : { query: request.query }),
        ...(Object.keys(filter).length === 0 ? {} : { filter }),
        sort: { timestamp: "last_edited_time", direction: "descending" },
        page_size: request.pageSize,
        ...optional("start_cursor", request.startCursor),
      })
      const answer = await call("POST", "/v1/search", undefined, body, signal)
      return parse(SearchListSchema, answer, "POST /v1/search")
    },
    async searchPages(request, signal) {
      const body = json({
        ...(request.query === undefined ? {} : { query: request.query }),
        filter: {
          property: "object",
          value: "page",
          ...(request.inTrash === undefined ? {} : { in_trash: request.inTrash }),
        },
        sort: { timestamp: "last_edited_time", direction: "descending" },
        page_size: request.pageSize,
        ...optional("start_cursor", request.startCursor),
      })
      const answer = await call("POST", "/v1/search", undefined, body, signal)
      const list = parse(PageListSchema, answer, "POST /v1/search")
      return {
        results: list.results,
        next_cursor: list.next_cursor,
        has_more: list.has_more,
        ...(list.request_status === undefined ? {} : { request_status: list.request_status }),
      }
    },
    async page(id, signal) {
      return parse(
        PageSchema,
        await call("GET", `/v1/pages/${encoded(id)}`, undefined, undefined, signal),
        "GET /v1/pages",
      )
    },
    async pageMarkdown(id, signal) {
      return parse(
        PageMarkdownSchema,
        await call(
          "GET",
          `/v1/pages/${encoded(id)}/markdown`,
          { markdown_version: "v2" },
          undefined,
          signal,
        ),
        "GET /v1/pages/markdown",
      )
    },
    async pageProperty(pageId, propertyId, pageSize, startCursor, signal) {
      return parse(
        PropertyItemSchema,
        await call(
          "GET",
          `/v1/pages/${encoded(pageId)}/properties/${encoded(propertyId)}`,
          { page_size: String(pageSize), ...optional("start_cursor", startCursor) },
          undefined,
          signal,
        ),
        "GET /v1/pages/property",
      )
    },
    async block(id, signal) {
      return parse(
        BlockSchema,
        await call("GET", `/v1/blocks/${encoded(id)}`, undefined, undefined, signal),
        "GET /v1/blocks",
      )
    },
    async blockChildren(id, pageSize, startCursor, signal) {
      const answer = await call(
        "GET",
        `/v1/blocks/${encoded(id)}/children`,
        { page_size: String(pageSize), ...optional("start_cursor", startCursor) },
        undefined,
        signal,
      )
      return parse(BlockListSchema, answer, "GET /v1/blocks/children")
    },
    async database(id, signal) {
      return parse(
        DatabaseSchema,
        await call("GET", `/v1/databases/${encoded(id)}`, undefined, undefined, signal),
        "GET /v1/databases",
      )
    },
    async dataSource(id, signal) {
      return parse(
        DataSourceSchema,
        await call("GET", `/v1/data_sources/${encoded(id)}`, undefined, undefined, signal),
        "GET /v1/data_sources",
      )
    },
    async queryDataSource(id, request, signal) {
      const wanted = request.filterProperties ?? []
      const filterProperties = wanted.includes("title") ? wanted : ["title", ...wanted]
      if (filterProperties.length > MAX_FILTER_PROPERTIES) {
        throw new Error(
          `filter_properties can name at most ${MAX_FILTER_PROPERTIES} properties; use notion_get_page_properties for more`,
        )
      }
      const lists =
        filterProperties.length <= 1
          ? [await queryOnce(id, request, filterProperties, signal)]
          : await (async () => {
              const answers = []
              for (const property of filterProperties) {
                answers.push(await queryOnce(id, request, [property], signal))
              }
              return answers
            })()
      const first = lists[0]
      if (first === undefined) {
        throw new Error("Notion returned no query result")
      }
      const merged = new Map<string, NotionSearchResult>()
      const order: string[] = []
      for (const list of lists) {
        for (const result of list.results) {
          const key = `${result.object}:${result.id}`
          const previous = merged.get(key)
          if (previous === undefined) {
            merged.set(key, result)
            order.push(key)
            continue
          }
          if (previous.object === "page" && result.object === "page") {
            merged.set(key, {
              ...previous,
              properties: { ...previous.properties, ...result.properties },
            })
          }
        }
      }
      return {
        results: order.map((key) => merged.get(key) as NotionSearchResult),
        next_cursor: first.next_cursor,
        has_more: first.has_more,
        ...(first.request_status === undefined ? {} : { request_status: first.request_status }),
      }
    },
    async comments(blockId, pageSize, startCursor, signal) {
      const answer = await call(
        "GET",
        "/v1/comments",
        {
          block_id: blockId,
          page_size: String(pageSize),
          ...optional("start_cursor", startCursor),
        },
        undefined,
        signal,
      )
      return parse(CommentListSchema, answer, "GET /v1/comments")
    },
    async users(pageSize, startCursor, signal) {
      const answer = await call(
        "GET",
        "/v1/users",
        { page_size: String(pageSize), ...optional("start_cursor", startCursor) },
        undefined,
        signal,
      )
      return parse(UserListSchema, answer, "GET /v1/users")
    },
    async createPage(request, signal) {
      const body = json({
        parent: request.parent,
        ...(request.properties === undefined ? {} : { properties: request.properties }),
        ...(request.markdown === undefined
          ? {}
          : { markdown: request.markdown, markdown_version: "v2" }),
      })
      return parse(
        PageSchema,
        await call("POST", "/v1/pages", undefined, body, signal),
        "POST /v1/pages",
      )
    },
    async updatePage(id, request, signal) {
      const body = json({
        ...(request.properties === undefined ? {} : { properties: request.properties }),
        ...(request.inTrash === undefined ? {} : { in_trash: request.inTrash }),
      })
      return parse(
        PageSchema,
        await call("PATCH", `/v1/pages/${encoded(id)}`, undefined, body, signal),
        "PATCH /v1/pages",
      )
    },
    async updatePageMarkdown(id, request, signal) {
      const body =
        request.kind === "insert"
          ? json({
              type: "insert_content",
              insert_content: {
                content: request.markdown,
                position: request.position,
              },
              markdown_version: "v2",
            })
          : json({
              type: "update_content",
              update_content: {
                content_updates: request.edits,
                ...(request.allowDeletingContent === true ? { allow_deleting_content: true } : {}),
              },
              markdown_version: "v2",
            })
      return parse(
        PageMarkdownSchema,
        await call("PATCH", `/v1/pages/${encoded(id)}/markdown`, undefined, body, signal),
        "PATCH /v1/pages/markdown",
      )
    },
    async updateBlock(id, body, signal) {
      return parse(
        BlockSchema,
        await call("PATCH", `/v1/blocks/${encoded(id)}`, undefined, body, signal),
        "PATCH /v1/blocks",
      )
    },
    async deleteBlock(id, signal) {
      return parse(
        BlockSchema,
        await call("DELETE", `/v1/blocks/${encoded(id)}`, undefined, undefined, signal),
        "DELETE /v1/blocks",
      )
    },
    async createComment(request, signal) {
      const target =
        request.discussionId !== undefined
          ? { discussion_id: request.discussionId }
          : request.parent !== undefined
            ? { parent: request.parent }
            : {}
      const body = json({
        ...target,
        markdown: request.markdown,
        markdown_version: "v2",
      })
      return parse(
        CommentSchema,
        await call("POST", "/v1/comments", undefined, body, signal),
        "POST /v1/comments",
      )
    },
  }
}
