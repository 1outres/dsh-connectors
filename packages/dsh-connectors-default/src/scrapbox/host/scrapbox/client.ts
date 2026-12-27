import type { z } from "zod"
import { json } from "../../../mail/library"
import { encodeTitle, pageUrl } from "../model/titles"
import {
  type EditChanges,
  Links1hopSchema,
  Links2hopSchema,
  MeSchema,
  PageListSchema,
  PageSchema,
  PreviewSchema,
  ProjectsSchema,
  type ScrapboxLine,
  type ScrapboxMe,
  type ScrapboxPageList,
  type ScrapboxPagePreview,
  type ScrapboxPreview,
  type ScrapboxProject,
  type ScrapboxRelatedPage,
  type ScrapboxRelatedPagination,
  type ScrapboxSearch,
  type ScrapboxSubmit,
  type ScrapboxUserRef,
  SearchSchema,
  SubmitSchema,
} from "./answers"
import type { ScrapboxApi } from "./api"
import { ScrapboxError } from "./failure"

export interface ScrapboxPage {
  readonly id: string
  readonly title: string
  readonly commitId: string
  readonly persistent: true
  readonly lines: readonly ScrapboxLine[]
  readonly links: readonly string[]
  readonly icons: readonly string[]
  readonly files: readonly string[]
  readonly descriptions: readonly string[]
  readonly created: number | undefined
  readonly updated: number | undefined
  readonly user: ScrapboxUserRef | null | undefined
  readonly lastUpdateUser: ScrapboxUserRef | null | undefined
  readonly users: readonly ScrapboxUserRef[]
}

export interface PageListRequest {
  readonly sort: "updated" | "created" | "accessed" | "linked" | "views" | "title"
  readonly limit: number
  readonly skip: number
}

export interface SearchRequest {
  readonly query: string
  readonly field: "title" | "lines"
  readonly any: boolean
  readonly sort: "pageRank" | "updated"
  readonly limit: number
}

export interface RelatedRequest {
  readonly limit: number
  readonly cursor?: string
}

export interface ScrapboxRelated {
  readonly pages: readonly ScrapboxRelatedPage[]
  readonly pagination: ScrapboxRelatedPagination
}

export interface ScrapboxClient {
  me(signal: AbortSignal): Promise<ScrapboxMe>
  projects(signal: AbortSignal): Promise<readonly ScrapboxProject[]>
  pages(project: string, request: PageListRequest, signal: AbortSignal): Promise<ScrapboxPageList>
  page(project: string, title: string, signal: AbortSignal): Promise<ScrapboxPage | undefined>
  search(project: string, request: SearchRequest, signal: AbortSignal): Promise<ScrapboxSearch>
  related(
    project: string,
    title: string,
    hop: 1 | 2,
    request: RelatedRequest,
    signal: AbortSignal,
  ): Promise<ScrapboxRelated>
  preview(project: string, body: EditChanges, signal: AbortSignal): Promise<ScrapboxPreview>
  submit(project: string, previewId: string, signal: AbortSignal): Promise<ScrapboxSubmit>
}

function parse<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const checked = schema.safeParse(value)
  if (!checked.success) {
    throw new ScrapboxError({
      kind: "unexpected",
      problem: `${what}: ${checked.error.message}`,
    })
  }
  return checked.data
}

const pagePath = (project: string, title: string) =>
  `/api/pages/v2/${encodeURIComponent(project)}/${encodeTitle(title)}`

export function createScrapboxClient(api: ScrapboxApi): ScrapboxClient {
  const page = async (
    project: string,
    title: string,
    signal: AbortSignal,
  ): Promise<ScrapboxPage | undefined> => {
    let answer: unknown
    try {
      answer = await api.call({
        method: "GET",
        path: pagePath(project, title),
        query: { followRename: "true" },
        signal,
      })
    } catch (error) {
      if (error instanceof ScrapboxError && error.failure.kind === "not-found") return undefined
      throw error
    }
    const parsed = parse(PageSchema, answer, "page")
    if (!parsed.persistent) return undefined
    if (parsed.id === undefined || parsed.title === undefined || parsed.commitId === undefined) {
      throw new ScrapboxError({
        kind: "unexpected",
        problem: "a page has no id, title or commit id",
      })
    }
    return {
      id: parsed.id,
      title: parsed.title,
      commitId: parsed.commitId,
      persistent: true,
      lines: parsed.lines,
      links: parsed.links,
      icons: parsed.icons,
      files: parsed.files,
      descriptions: parsed.descriptions,
      created: parsed.created,
      updated: parsed.updated,
      user: parsed.user,
      lastUpdateUser: parsed.lastUpdateUser,
      users: parsed.users,
    }
  }

  return {
    async me(signal) {
      return parse(
        MeSchema,
        await api.call({ method: "GET", path: "/api/users/me", signal }),
        "account",
      )
    },
    async projects(signal) {
      const answer = parse(
        ProjectsSchema,
        await api.call({ method: "GET", path: "/api/projects", signal }),
        "projects",
      )
      return answer.projects
    },
    async pages(project, request, signal) {
      return parse(
        PageListSchema,
        await api.call({
          method: "GET",
          path: `/api/pages/${encodeURIComponent(project)}`,
          query: {
            sort: request.sort,
            limit: String(request.limit),
            skip: String(request.skip),
          },
          signal,
        }),
        "page list",
      )
    },
    page,
    async search(project, request, signal) {
      return parse(
        SearchSchema,
        await api.call({
          method: "GET",
          path: `/api/pages/${encodeURIComponent(project)}/search/query`,
          query: {
            q: request.query,
            field: request.field,
            limit: String(request.limit),
            sort: request.sort,
            ...(request.any ? { op: "or" } : {}),
          },
          signal,
        }),
        "search",
      )
    },
    async related(project, title, hop, request, signal) {
      const answer = await api.call({
        method: "GET",
        path: `${pagePath(project, title)}/links${hop}hop`,
        query: {
          perPage: String(request.limit),
          ...(request.cursor === undefined ? {} : { nextId: request.cursor }),
        },
        signal,
      })
      if (hop === 1) {
        const parsed = parse(Links1hopSchema, answer, "related pages")
        return { pages: parsed.links1hop, pagination: parsed.pagination }
      }
      const parsed = parse(Links2hopSchema, answer, "related pages")
      return { pages: parsed.links2hop, pagination: parsed.pagination }
    },
    async preview(project, body, signal) {
      return parse(
        PreviewSchema,
        await api.call({
          method: "POST",
          path: `/api/pages/v2/${encodeURIComponent(project)}/page-edit-for-ai/preview`,
          body: json(body),
          signal,
        }),
        "edit preview",
      )
    },
    async submit(project, previewId, signal) {
      return parse(
        SubmitSchema,
        await api.call({
          method: "POST",
          path: `/api/pages/v2/${encodeURIComponent(project)}/page-edit-for-ai/submit`,
          body: json({ previewId }),
          signal,
        }),
        "edit submit",
      )
    },
  }
}

export { pageUrl, type ScrapboxPagePreview }
