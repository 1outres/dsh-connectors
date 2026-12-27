import { z } from "zod"

export const RichTextSchema = z
  .object({
    type: z.string(),
    plain_text: z.string(),
    href: z.string().nullable().optional(),
    annotations: z
      .object({
        bold: z.boolean().optional(),
        italic: z.boolean().optional(),
        strikethrough: z.boolean().optional(),
        underline: z.boolean().optional(),
        code: z.boolean().optional(),
        color: z.string().optional(),
      })
      .passthrough()
      .optional(),
    text: z
      .object({
        content: z.string(),
        link: z.object({ url: z.string() }).nullable().optional(),
      })
      .passthrough()
      .optional(),
    equation: z.object({ expression: z.string() }).passthrough().optional(),
    mention: z.unknown().optional(),
  })
  .passthrough()

export type RichText = z.infer<typeof RichTextSchema>

export const UserRefSchema = z
  .object({
    id: z.string(),
    object: z.string().optional(),
  })
  .passthrough()

export const PageSchema = z
  .object({
    object: z.literal("page"),
    id: z.string(),
    created_time: z.string(),
    last_edited_time: z.string(),
    in_trash: z.boolean(),
    url: z.string(),
    parent: z.record(z.string(), z.unknown()),
    properties: z.record(z.string(), z.unknown()),
    created_by: UserRefSchema.optional(),
    last_edited_by: UserRefSchema.optional(),
  })
  .passthrough()

export type NotionPage = z.infer<typeof PageSchema>

export const DataSourceSchema = z
  .object({
    object: z.literal("data_source"),
    id: z.string(),
    title: z.array(RichTextSchema),
    properties: z.record(z.string(), z.unknown()),
    parent: z.record(z.string(), z.unknown()),
    last_edited_time: z.string(),
    in_trash: z.boolean(),
  })
  .passthrough()

export type NotionDataSource = z.infer<typeof DataSourceSchema>

export const DatabaseSchema = z
  .object({
    object: z.literal("database"),
    id: z.string(),
    title: z.array(RichTextSchema),
    data_sources: z.array(
      z
        .object({
          id: z.string(),
          name: z.string().nullable().optional(),
          title: z.array(RichTextSchema).optional(),
        })
        .passthrough(),
    ),
    parent: z.record(z.string(), z.unknown()),
    last_edited_time: z.string().optional(),
    in_trash: z.boolean().optional(),
  })
  .passthrough()

export type NotionDatabase = z.infer<typeof DatabaseSchema>

export const BlockSchema = z
  .object({
    object: z.literal("block"),
    id: z.string(),
    type: z.string(),
    parent: z.record(z.string(), z.unknown()),
    created_time: z.string(),
    last_edited_time: z.string(),
    created_by: UserRefSchema.optional(),
    last_edited_by: UserRefSchema.optional(),
    has_children: z.boolean(),
    in_trash: z.boolean(),
  })
  .passthrough()

export type NotionBlock = z.infer<typeof BlockSchema>

export const UserSchema = z
  .object({
    object: z.literal("user"),
    id: z.string(),
    name: z.string().nullable().optional(),
    avatar_url: z.string().nullable().optional(),
    type: z.enum(["person", "bot"]),
    bot: z
      .object({
        owner: z.object({ type: z.string() }).passthrough().optional(),
        workspace_name: z.string().nullable().optional(),
        workspace_id: z.string().optional(),
      })
      .passthrough()
      .optional(),
    person: z
      .object({
        email: z.string().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough()

export type NotionUser = z.infer<typeof UserSchema>

export const CommentSchema = z
  .object({
    object: z.literal("comment"),
    id: z.string(),
    parent: z.record(z.string(), z.unknown()),
    discussion_id: z.string(),
    created_time: z.string(),
    last_edited_time: z.string(),
    created_by: UserRefSchema.optional(),
    rich_text: z.array(RichTextSchema),
    display_name: z
      .object({
        type: z.string(),
        resolved_name: z.string().nullable(),
      })
      .passthrough()
      .optional(),
    attachments: z.array(z.record(z.string(), z.unknown())).optional(),
    original_content_deleted: z.boolean().optional(),
    has_pending_attachments: z.boolean().optional(),
    property_id: z.string().optional(),
  })
  .passthrough()

export type NotionComment = z.infer<typeof CommentSchema>

export const PageMarkdownSchema = z
  .object({
    object: z.literal("page_markdown"),
    id: z.string(),
    markdown: z.string(),
    truncated: z.boolean(),
    unknown_block_ids: z.array(z.string()),
    warnings: z.array(z.object({ code: z.string(), message: z.string() })).optional(),
  })
  .passthrough()

export type NotionPageMarkdown = z.infer<typeof PageMarkdownSchema>

export const PropertyItemSchema = z
  .object({
    object: z.string(),
  })
  .passthrough()

export type NotionPropertyItem = z.infer<typeof PropertyItemSchema>

export const ErrorAnswerSchema = z
  .object({
    object: z.literal("error"),
    status: z.number().optional(),
    code: z.string().optional(),
    message: z.string(),
    request_id: z.string().optional(),
    additional_data: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough()

export type NotionErrorAnswer = z.infer<typeof ErrorAnswerSchema>

export const RequestStatusSchema = z
  .object({
    type: z.string(),
    incomplete_reason: z.string().optional(),
  })
  .passthrough()

export const PaginatedSchema = <T extends z.ZodType>(result: T) =>
  z
    .object({
      object: z.literal("list"),
      results: z.array(result),
      next_cursor: z.string().nullable(),
      has_more: z.boolean(),
      request_status: RequestStatusSchema.optional(),
    })
    .passthrough()

export const SearchResultSchema = z.discriminatedUnion("object", [PageSchema, DataSourceSchema])

export type NotionSearchResult = z.infer<typeof SearchResultSchema>

export const PageListSchema = PaginatedSchema(PageSchema)
export const SearchListSchema = PaginatedSchema(SearchResultSchema)
export const DataSourceQueryListSchema = PaginatedSchema(SearchResultSchema)
export const BlockListSchema = PaginatedSchema(BlockSchema)
export const UserListSchema = PaginatedSchema(UserSchema)
export const CommentListSchema = PaginatedSchema(CommentSchema)
