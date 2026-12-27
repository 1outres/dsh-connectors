import type {
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorPoll,
} from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../mail/library"
import type { ScrapboxAccess } from "./access"
import { pageUrl } from "./model/titles"
import type { ScrapboxPageSummary } from "./scrapbox/answers"
import { ScrapboxError } from "./scrapbox/failure"

export const PAGE_CREATED = "scrapbox.page.created"
export const PAGE_UPDATED = "scrapbox.page.updated"

const INTERVAL_MS = 300_000
const PAGE_LIMIT = 100
const MAX_PAGES = 10
const MAX_CHANGED = PAGE_LIMIT * MAX_PAGES

const ProjectCursorSchema = z.object({
  pageUpdated: z.number(),
  projectUpdated: z.number(),
})

const CursorSchema = z.object({
  projects: z.record(z.string(), ProjectCursorSchema),
})

type Cursor = z.infer<typeof CursorSchema>
type ProjectCursor = z.infer<typeof ProjectCursorSchema>

const cursorOf = (value: ConnectorJson | undefined): Cursor | undefined => {
  const checked = CursorSchema.safeParse(value)
  return checked.success ? checked.data : undefined
}

function eventOf(
  access: ScrapboxAccess,
  project: string,
  page: ScrapboxPageSummary,
  previousPageUpdated: number,
): ConnectorEvent {
  const created = page.created > previousPageUpdated
  const title = oneLine(page.title)
  const projectName = oneLine(project)
  return {
    key: `scrapbox:${project}:${page.id}:${page.updated}`,
    kind: created ? PAGE_CREATED : PAGE_UPDATED,
    occurredAt: page.updated * 1000,
    summary: created
      ? `New page "${title}" in project "${projectName}"`
      : `Page "${title}" changed in project "${projectName}"`,
    ref: {
      project,
      page_id: page.id,
      title: page.title,
      url: pageUrl(access.server, project, page.title),
    },
    own: page.lastUpdateUser?.id === access.me.id,
  }
}

const initialCursor = (
  projects: readonly { readonly name: string; readonly updated: number }[],
) => ({
  projects: Object.fromEntries(
    projects.map((project): [string, ProjectCursor] => [
      project.name,
      { pageUpdated: project.updated, projectUpdated: project.updated },
    ]),
  ),
})

export function scrapboxEvents(): ConnectorEventSource<ScrapboxAccess> {
  return {
    kinds: [
      {
        kind: PAGE_CREATED,
        label: { en: "A new Cosense page", ja: "Cosense の新しいページ" },
      },
      {
        kind: PAGE_UPDATED,
        label: { en: "A Cosense page was changed", ja: "Cosense のページが変更されました" },
      },
    ],
    urgency: "batched",
    intervalMs: INTERVAL_MS,
    async poll(source, value): Promise<ConnectorPoll> {
      const access = source.connection.access
      const previous = cursorOf(value)
      const projects = await access.client.projects(source.signal)
      if (previous === undefined) {
        return { events: [], cursor: initialCursor(projects) }
      }
      const nextProjects: Record<string, ProjectCursor> = { ...previous.projects }
      const events: ConnectorEvent[] = []
      const gaps: string[] = []
      const current = new Set(projects.map((project) => project.name))
      for (const name of Object.keys(previous.projects)) {
        if (!current.has(name)) {
          delete nextProjects[name]
          gaps.push(`The Cosense project "${name}" is no longer readable.`)
        }
      }
      for (const project of projects) {
        const cursor = previous.projects[project.name]
        if (cursor === undefined) {
          nextProjects[project.name] = {
            pageUpdated: project.updated,
            projectUpdated: project.updated,
          }
          continue
        }
        if (project.updated <= cursor.projectUpdated) continue
        let latest = cursor.pageUpdated
        let processed = 0
        let truncated = false
        try {
          for (let page = 0; page < MAX_PAGES; page += 1) {
            const result = await access.client.pages(
              project.name,
              { sort: "updated", limit: PAGE_LIMIT, skip: page * PAGE_LIMIT },
              source.signal,
            )
            let reachedOld = false
            for (const summary of result.pages) {
              if (summary.updated <= cursor.pageUpdated) {
                reachedOld = true
                break
              }
              if (processed >= MAX_CHANGED) {
                truncated = true
                break
              }
              events.push(eventOf(access, project.name, summary, cursor.pageUpdated))
              processed += 1
              latest = Math.max(latest, summary.updated)
            }
            if (reachedOld) break
            if (result.pages.length < PAGE_LIMIT) break
            if (processed >= MAX_CHANGED) {
              truncated = true
              break
            }
          }
        } catch (error) {
          if (
            error instanceof ScrapboxError &&
            (error.failure.kind === "forbidden" || error.failure.kind === "not-found")
          ) {
            delete nextProjects[project.name]
            gaps.push(`The Cosense project "${project.name}" is no longer readable.`)
            continue
          }
          throw error
        }
        if (truncated) {
          gaps.push(
            `The Cosense project "${project.name}" had more than ${MAX_CHANGED} changed pages. Some changes were not reported.`,
          )
        }
        nextProjects[project.name] = {
          pageUpdated: latest,
          projectUpdated: project.updated,
        }
      }
      return {
        events,
        cursor: { projects: nextProjects },
        ...(gaps.length === 0 ? {} : { gap: gaps.join(" ") }),
      }
    },
  }
}
