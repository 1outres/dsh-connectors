import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import type { z } from "zod"
import { json } from "../../../mail/library"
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
import type { NotionApi, NotionHttpMethod, NotionTarget } from "./api"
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

function decodePropertyId(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new Error("property_id is not a URL-encoded id")
  }
}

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
    target: NotionTarget,
    query: Readonly<Record<string, string | readonly string[]>> | undefined,
    body: ConnectorJson | undefined,
    signal: AbortSignal,
  ) =>
    api.request(
      method,
      target,
      { ...(query === undefined ? {} : { query }), ...(body === undefined ? {} : { body }) },
      signal,
    )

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
      const decoded = decodePropertyId(propertyId)
      return parse(
        PropertyItemSchema,
        await call(
          "GET",
          ["v1", "pages", pageId, "properties", decoded],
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
      const query = { filter_properties: filterProperties }
      const body = json({
        ...(request.filter === undefined ? {} : { filter: request.filter }),
        ...(request.sorts === undefined ? {} : { sorts: request.sorts }),
        page_size: request.pageSize,
        ...optional("start_cursor", request.startCursor),
        ...(request.resultType === undefined ? {} : { result_type: request.resultType }),
      })
      const answer = await call(
        "POST",
        `/v1/data_sources/${encoded(id)}/query`,
        query,
        body,
        signal,
      )
      return parse(DataSourceQueryListSchema, answer, "POST /v1/data_sources/query")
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
