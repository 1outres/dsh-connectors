import type {
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorPoll,
} from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../mail/library"
import type { ScrapboxAccess } from "./access"
import { pageUrl, projectsOf } from "./model/titles"
import type { ScrapboxPageSummary } from "./scrapbox/answers"
import { ScrapboxError } from "./scrapbox/failure"

export const PAGE_CREATED = "scrapbox.page.created"
export const PAGE_UPDATED = "scrapbox.page.updated"

const INTERVAL_MS = 300_000
const PAGE_LIMIT = 100
const MAX_PAGES = 10
const MAX_CHANGED = PAGE_LIMIT * MAX_PAGES
const EMPTY_CURSOR: ConnectorJson = { projects: {} }

const ProjectCursorSchema = z.object({
  pageUpdated: z.number(),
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

const unreadable = (project: string) => `The Cosense project "${project}" is no longer readable.`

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
      const configured = [...new Set(projectsOf(source.settings.projects))]
      if (configured.length === 0) {
        return { events: [], cursor: EMPTY_CURSOR }
      }
      const previous = cursorOf(value)
      const nextProjects: Record<string, ProjectCursor> = {}
      const events: ConnectorEvent[] = []
      const gaps: string[] = []
      for (const name of configured) {
        const cursor = previous?.projects[name]
        try {
          const newest = await access.client.pages(
            name,
            { sort: "updated", limit: 1, skip: 0 },
            source.signal,
          )
          if (cursor === undefined) {
            nextProjects[name] = { pageUpdated: newest.pages[0]?.updated ?? 0 }
            continue
          }
          const head = newest.pages[0]
          if (head === undefined || head.updated <= cursor.pageUpdated) {
            nextProjects[name] = cursor
            continue
          }
          let latest = cursor.pageUpdated
          let processed = 0
          let truncated = false
          for (let page = 0; page < MAX_PAGES; page += 1) {
            const result = await access.client.pages(
              name,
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
              events.push(eventOf(access, name, summary, cursor.pageUpdated))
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
          if (truncated) {
            gaps.push(
              `The Cosense project "${name}" had more than ${MAX_CHANGED} changed pages. Some changes were not reported.`,
            )
          }
          nextProjects[name] = { pageUpdated: latest }
        } catch (error) {
          if (
            error instanceof ScrapboxError &&
            (error.failure.kind === "forbidden" || error.failure.kind === "not-found")
          ) {
            gaps.push(unreadable(name))
            continue
          }
          throw error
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
