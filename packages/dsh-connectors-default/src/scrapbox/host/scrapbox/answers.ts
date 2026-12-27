import { z } from "zod"

export const UserRefSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  displayName: z.string().optional(),
  email: z.string().optional(),
})

export const MeSchema = z.object({
  isGuest: z.boolean().optional(),
  id: z.string().optional(),
  name: z.string().optional(),
  displayName: z.string().optional(),
  email: z.string().optional(),
})

export const ProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  displayName: z.string().optional(),
  publicVisible: z.boolean().optional(),
  isMember: z.boolean().optional(),
  created: z.number().optional(),
  updated: z.number(),
})

export const ProjectsSchema = z.object({
  projects: z.array(ProjectSchema),
})

export const LineSchema = z.object({
  id: z.string(),
  text: z.string(),
  created: z.number().optional(),
  updated: z.number().optional(),
  userId: z.string().optional(),
})

export const PageSchema = z.object({
  id: z.string().optional(),
  title: z.string().optional(),
  commitId: z.string().optional(),
  persistent: z.boolean(),
  lines: z.array(LineSchema).default([]),
  links: z.array(z.string()).default([]),
  icons: z.array(z.string()).default([]),
  files: z.array(z.string()).default([]),
  descriptions: z.array(z.string()).default([]),
  created: z.number().optional(),
  updated: z.number().optional(),
  user: UserRefSchema.nullable().optional(),
  lastUpdateUser: UserRefSchema.nullable().optional(),
  users: z.array(UserRefSchema).default([]),
})

export const PageSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  updated: z.number(),
  created: z.number(),
  descriptions: z.array(z.string()).default([]),
  user: UserRefSchema.nullable().optional(),
  lastUpdateUser: UserRefSchema.nullable().optional(),
  users: z.array(UserRefSchema).default([]),
  linked: z.number().optional(),
  views: z.number().optional(),
  linesCount: z.number().optional(),
  charsCount: z.number().optional(),
})

export const PageListSchema = z.object({
  projectName: z.string().optional(),
  skip: z.number(),
  limit: z.number(),
  count: z.number(),
  pages: z.array(PageSummarySchema),
})

export const SearchPageSchema = z.object({
  id: z.string(),
  title: z.string(),
  image: z.string().optional(),
  words: z.array(z.string()).default([]),
  lines: z.array(z.string()).default([]),
})

export const SearchSchema = z.object({
  projectName: z.string().optional(),
  searchQuery: z.string().optional(),
  query: z
    .object({
      words: z.array(z.string()),
      excludes: z.array(z.string()),
    })
    .optional(),
  limit: z.number().optional(),
  count: z.number(),
  existsExactTitleMatch: z.boolean().optional(),
  field: z.string().optional(),
  backend: z.string().optional(),
  pages: z.array(SearchPageSchema),
})

export const RelatedPageSchema = z.object({
  id: z.string(),
  title: z.string(),
  titleLc: z.string().optional(),
  image: z.string().nullable().optional(),
  descriptions: z.array(z.string()).default([]),
  linksLc: z.array(z.string()).default([]),
  linked: z.number().default(0),
  pageRank: z.number().default(0),
  created: z.number().default(0),
  updated: z.number().default(0),
  accessed: z.number().optional(),
  charsCount: z.number().optional(),
  user: UserRefSchema.nullable().optional(),
  lastUpdateUser: UserRefSchema.nullable().optional(),
  users: z.array(UserRefSchema).default([]),
})

export const PaginationSchema = z.object({
  perPage: z.number(),
  total: z.number(),
  hasNext: z.boolean(),
  nextId: z.string().nullable(),
  totalExceedsLimit: z.boolean().optional(),
  totalLimit: z.number().optional(),
})

export const Links1hopSchema = z.object({
  links1hop: z.array(RelatedPageSchema),
  pagination: PaginationSchema,
})

export const Links2hopSchema = z.object({
  links2hop: z.array(RelatedPageSchema),
  pagination: PaginationSchema,
})

export const PreviewPageSchema = z.object({
  title: z.string().optional(),
  commitId: z.string().optional(),
  persistent: z.boolean().optional(),
  lines: z.array(LineSchema).optional(),
})

export const PreviewSchema = z.object({
  previewId: z.string(),
  expireAt: z.string(),
  pagePreview: PreviewPageSchema.nullable().optional(),
  pageDelete: z.boolean().optional(),
})

export const SubmitSchema = z.object({
  commitId: z.string(),
  page: z.object({ title: z.string() }).nullable().optional(),
  titleChanged: z.object({ from: z.string(), to: z.string() }).optional(),
  pageDeleted: z.object({ title: z.string() }).optional(),
})

export type ScrapboxUserRef = z.infer<typeof UserRefSchema>
export type ScrapboxMe = z.infer<typeof MeSchema>
export type ScrapboxProject = z.infer<typeof ProjectSchema>
export type ScrapboxLine = z.infer<typeof LineSchema>
export type ScrapboxPageSummary = z.infer<typeof PageSummarySchema>
export type ScrapboxPageList = z.infer<typeof PageListSchema>
export type ScrapboxSearchPage = z.infer<typeof SearchPageSchema>
export type ScrapboxSearch = z.infer<typeof SearchSchema>
export type ScrapboxRelatedPage = z.infer<typeof RelatedPageSchema>
export type ScrapboxRelatedPagination = z.infer<typeof PaginationSchema>
export type ScrapboxPagePreview = z.infer<typeof PreviewPageSchema>
export type ScrapboxPreview = z.infer<typeof PreviewSchema>
export type ScrapboxSubmit = z.infer<typeof SubmitSchema>

export interface RawInsertChange {
  readonly _insert: string
  readonly lines: { readonly id: string; readonly text: string }
}

export interface RawUpdateChange {
  readonly _update: string
  readonly lines: { readonly text: string }
}

export interface RawDeleteChange {
  readonly _delete: string
}

export interface RawPageDelete {
  readonly deleted: true
}

export type RawChange = RawInsertChange | RawUpdateChange | RawDeleteChange | RawPageDelete

export interface EditChanges {
  readonly pageId?: string
  readonly changes: readonly RawChange[]
}
