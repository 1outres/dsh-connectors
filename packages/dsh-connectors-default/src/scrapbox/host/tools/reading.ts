import type { ConnectorJson, ConnectorTool } from "@loutres/dsh-connectors/contract"
import { oneLine, untrusted } from "../../../mail/library"
import { accessOf, type ScrapboxAccess } from "../access"
import { fittedPageText } from "../model/text"
import { pageUrl, titleOf } from "../model/titles"
import type { ScrapboxPageSummary, ScrapboxRelatedPage } from "../scrapbox/answers"
import type { ScrapboxPage } from "../scrapbox/client"
import {
  DOCUMENT_RESULT_CHARS,
  hopOf,
  LIST_RESULT_CHARS,
  limitOf,
  offsetOf,
  projectOf,
  queryOf,
  skipOf,
  tool,
  UNTRUSTED,
} from "./kit"

const dateText = (seconds: number | undefined): string =>
  seconds === undefined ? "unknown" : new Date(seconds * 1000).toISOString()

function pageLine(page: ScrapboxPageSummary): string {
  const parts = [
    oneLine(page.title),
    `updated ${dateText(page.updated)}`,
    ...(page.descriptions[0] === undefined ? [] : [oneLine(page.descriptions[0])]),
  ]
  return `- ${parts.join(" · ")}`
}

function relatedLine(page: ScrapboxRelatedPage): string {
  return `- ${oneLine(page.title)} · linked ${page.linked} · updated ${dateText(page.updated)}`
}

function pageData(
  server: string,
  project: string,
  page: ScrapboxPage,
  offset: number,
  shown: number,
  next: number,
  total: number,
): ConnectorJson {
  return {
    project,
    title: page.title,
    id: page.id,
    url: pageUrl(server, project, page.title),
    commitId: page.commitId,
    persistent: true,
    lines: page.lines.length,
    characters: total,
    offset,
    length: shown,
    nextOffset: next < total ? next : null,
    links: page.links,
    icons: page.icons,
    files: page.files,
    created: page.created ?? null,
    updated: page.updated ?? null,
    user: page.user ?? null,
    lastUpdateUser: page.lastUpdateUser ?? null,
  }
}

export function readingTools(): ConnectorTool<ScrapboxAccess, undefined>[] {
  return [
    tool({
      name: "search",
      description: `Search Cosense pages by titles or lines in one project. Use Cosense's search syntax: spaces for AND, - to exclude, and quotes for a phrase. It returns the pages and the lines that matched. ${UNTRUSTED}`,
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        query: {
          type: "string",
          required: true,
          description: "The words to find. Cosense's search syntax applies.",
        },
        mode: {
          type: "string",
          enum: ["text", "title"],
          description: "Search the lines (text, default) or the titles.",
        },
        match: {
          type: "string",
          enum: ["all", "any"],
          description: "Find pages with all words (default) or any word.",
        },
        sort: {
          type: "string",
          enum: ["pageRank", "updated"],
          description: "The order of the pages. Default is pageRank.",
        },
        limit: { type: "integer", description: "1 to 100; default 20." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Search Cosense?",
        fields: [
          { label: "Project", value: args.project },
          { label: "Query", value: args.query },
          ...(args.mode === undefined ? [] : [{ label: "Mode", value: args.mode }]),
        ],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const project = projectOf(run, args.project)
        const query = queryOf(args.query)
        const result = await access.client.search(
          project,
          {
            query,
            field: args.mode === "title" ? "title" : "lines",
            any: args.match === "any",
            sort: args.sort ?? "pageRank",
            limit: limitOf(args.limit, 1, 100, 20),
          },
          run.signal,
        )
        const lines = result.pages.map((page) => {
          const head = `- ${oneLine(page.title)}`
          const matched = page.lines.map((line) => `  ${oneLine(line)}`)
          return [head, ...matched].join("\n")
        })
        return {
          text:
            lines.length === 0
              ? "No pages matched."
              : untrusted("Cosense search results", lines.join("\n")),
          data: {
            project,
            count: result.count,
            pages: result.pages.map((page) => ({
              id: page.id,
              title: page.title,
              words: page.words,
              lines: page.lines,
            })),
          },
        }
      },
    }),
    tool({
      name: "read_page",
      description: `Read one Cosense page: its lines, links, icons and file references. A long page comes in parts: call again with the offset it gives. ${UNTRUSTED}`,
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        title: { type: "string", required: true, description: "The page title." },
        offset: {
          type: "integer",
          description: "The character position to start at; default 0.",
        },
        limit: {
          type: "integer",
          description: "The number of characters to show, 1 to 100000; default 100000.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Cosense page?",
        fields: [
          { label: "Project", value: args.project },
          { label: "Page", value: args.title },
        ],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const project = projectOf(run, args.project)
        const title = titleOf(args.title)
        const page = await access.client.page(project, title, run.signal)
        if (page === undefined) {
          throw new Error(`There is no page named "${title}" in project "${project}".`)
        }
        const full =
          page.lines.length === 0 ? page.title : page.lines.map((line) => line.text).join("\n")
        const offset = offsetOf(args.offset)
        const limit = limitOf(args.limit, 1, DOCUMENT_RESULT_CHARS, DOCUMENT_RESULT_CHARS)
        const fitted = fittedPageText(
          "Cosense page text",
          full,
          offset,
          limit,
          DOCUMENT_RESULT_CHARS,
          (next) => `call scrapbox_read_page again with offset ${next}`,
        )
        return {
          text: fitted.text,
          data: pageData(
            access.server,
            project,
            page,
            offset,
            fitted.shown,
            fitted.next,
            full.length,
          ),
        }
      },
    }),
    tool({
      name: "list_pages",
      description: `List Cosense pages in one project. The default order is the newest change first. Each page has its title, update time and first descriptions. ${UNTRUSTED}`,
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        sort: {
          type: "string",
          enum: ["updated", "created", "accessed", "linked", "views", "title"],
          description: "The order of the pages. Default is updated.",
        },
        limit: { type: "integer", description: "1 to 1000; default 50." },
        skip: { type: "integer", description: "Skip this many; default 0." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Cosense pages?",
        fields: [{ label: "Project", value: args.project }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const project = projectOf(run, args.project)
        const result = await access.client.pages(
          project,
          {
            sort: args.sort ?? "updated",
            limit: limitOf(args.limit, 1, 1000, 50),
            skip: skipOf(args.skip),
          },
          run.signal,
        )
        const lines = result.pages.map(pageLine)
        return {
          text: lines.length === 0 ? "No pages." : untrusted("Cosense page list", lines.join("\n")),
          data: {
            project,
            count: result.count,
            skip: result.skip,
            limit: result.limit,
            pages: result.pages.map((page) => ({
              title: page.title,
              updated: page.updated,
            })),
          },
        }
      },
    }),
    tool({
      name: "related_pages",
      description: `List 1-hop pages that link to this page (backlinks) or 2-hop related pages. Use the next cursor for more. ${UNTRUSTED}`,
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        title: { type: "string", required: true, description: "The page title." },
        hop: {
          type: "integer",
          description: "1 for pages that link to this page, 2 for related pages. Default is 1.",
        },
        limit: { type: "integer", description: "1 to 1000; default 50." },
        cursor: {
          type: "string",
          description: "The next id from a previous call.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List related Cosense pages?",
        fields: [
          { label: "Project", value: args.project },
          { label: "Page", value: args.title },
          { label: "Hop", value: String(args.hop ?? 1) },
        ],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const project = projectOf(run, args.project)
        const title = titleOf(args.title)
        const hop = hopOf(args.hop)
        const result = await access.client.related(
          project,
          title,
          hop,
          {
            limit: limitOf(args.limit, 1, 1000, 50),
            ...(args.cursor === undefined ? {} : { cursor: args.cursor }),
          },
          run.signal,
        )
        const lines = result.pages.map(relatedLine)
        return {
          text:
            lines.length === 0
              ? "No related pages."
              : untrusted("Cosense related pages", lines.join("\n")),
          data: {
            project,
            title,
            hop,
            pages: result.pages.map((page) => ({
              title: page.title,
              updated: page.updated,
              linked: page.linked,
            })),
            pagination: {
              hasNext: result.pagination.hasNext,
              nextId: result.pagination.nextId,
              total: result.pagination.total,
              perPage: result.pagination.perPage,
            },
          },
        }
      },
    }),
  ]
}
