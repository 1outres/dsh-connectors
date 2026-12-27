import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { json, oneLine } from "../../../mail/library"
import type { NotionAccess } from "../access"
import { accessOf } from "../access"
import { PREVIEW_BODY_CHARS, PREVIEW_FIELD_CHARS } from "../model/limits"
import { pageData, pageSummary, pageTitle } from "../model/page"
import { propertyEntries } from "../model/properties"
import { richTextOf } from "../model/rich-text"
import {
  ContentSnapshotSchema,
  dataSourceFacts,
  dataSourceParentFacts,
  PageSnapshotSchema,
  ParentFactsSchema,
  pageFacts,
  pageParentFacts,
  propertySnapshot,
  sameDataSource,
  samePage,
  snapshotOf,
} from "../model/snapshots"
import {
  field,
  markdownBody,
  pageParameter,
  parseInput,
  parseValue,
  schemaTool,
  tool,
  UNTRUSTED,
} from "./kit"

const CREATE_ARGS = z.object({
  parent_page_id: z.string().min(1).optional(),
  parent_data_source_id: z.string().min(1).optional(),
  title: z.string().optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  markdown: z.string().optional(),
})

type CreateArguments = z.infer<typeof CREATE_ARGS>

type CreateInput =
  | {
      readonly parent: "page"
      readonly parentId: string
      readonly title: string
      readonly markdown?: string
    }
  | {
      readonly parent: "data_source"
      readonly parentId: string
      readonly properties: Record<string, unknown>
      readonly markdown?: string
    }

const UPDATE_PROPERTIES_ARGS = z.object({
  page_id: z.string().min(1),
  properties: z.record(z.string(), z.unknown()),
})

function createInputOf(args: CreateArguments): CreateInput {
  const pageId = args.parent_page_id
  const dataSourceId = args.parent_data_source_id
  if (pageId !== undefined && dataSourceId !== undefined) {
    throw new Error("give exactly one of parent_page_id and parent_data_source_id")
  }
  if (pageId !== undefined) {
    const title = args.title
    if (title === undefined || title.trim() === "") {
      throw new Error("title is needed for a page under another page")
    }
    if (args.properties !== undefined) {
      throw new Error("use title, not properties, for a page under another page")
    }
    return {
      parent: "page",
      parentId: pageId,
      title,
      ...(args.markdown === undefined ? {} : { markdown: args.markdown }),
    }
  }
  if (dataSourceId === undefined) {
    throw new Error("give exactly one of parent_page_id and parent_data_source_id")
  }
  const properties = args.properties
  if (properties === undefined || Object.keys(properties).length === 0) {
    throw new Error("properties is needed for a page in a data source")
  }
  if (args.title !== undefined) {
    throw new Error("use properties, not title, for a page in a data source")
  }
  return {
    parent: "data_source",
    parentId: dataSourceId,
    properties,
    ...(args.markdown === undefined ? {} : { markdown: args.markdown }),
  }
}

const propertiesPreview = (properties: Record<string, unknown>) =>
  propertyEntries(properties)
    .map(({ name, text }) => `${name}=${oneLine(text)}`)
    .join("; ")

export function pageTools(): ConnectorTool<NotionAccess, undefined>[] {
  return [
    schemaTool({
      name: "create_page",
      description: `Create a Notion page under a page or data source. Ask the user first. Give title for a page under another page, or properties for a page in a data source. Markdown becomes page content. ${UNTRUSTED}`,
      inputSchema: {
        type: "object",
        properties: {
          parent_page_id: { type: "string", description: "The parent page id." },
          parent_data_source_id: { type: "string", description: "The parent data source id." },
          title: { type: "string", description: "The title of a page under another page." },
          properties: {
            type: "object",
            description: "Notion page property values for a data source page.",
          },
          markdown: {
            type: "string",
            description: "Initial page content as Notion-flavored Markdown.",
          },
        },
      },
      permission: { default: "ask" },
      exclusive: "write",
      maxResultChars: 64_000,
      snapshot: async (rawArgs, run) => {
        const args = createInputOf(parseInput(CREATE_ARGS, rawArgs, "notion_create_page"))
        const access = accessOf(run)
        if (args.parent === "page") {
          const parent = await access.client.page(args.parentId, run.signal)
          if (parent.in_trash) throw new Error("the parent page is in the trash")
          return pageParentFacts(parent)
        }
        const parent = await access.client.dataSource(args.parentId, run.signal)
        if (parent.in_trash) throw new Error("the parent data source is in the trash")
        return dataSourceParentFacts(parent)
      },
      preview: (rawArgs, snapshot) => {
        const args = createInputOf(parseInput(CREATE_ARGS, rawArgs, "notion_create_page"))
        const parent = parseValue(ParentFactsSchema, snapshot ?? {}, "notion_create_page")
        const markdown = markdownBody(args.markdown ?? "", PREVIEW_BODY_CHARS)
        return {
          title: "Create a Notion page?",
          fields: [
            field(
              "Parent",
              parent.kind === "page"
                ? `page: ${parent.page.title || parent.page.id}`
                : `data source: ${parent.dataSource.title || parent.dataSource.id}`,
              PREVIEW_FIELD_CHARS,
            ),
            ...(args.parent === "page" ? [field("Title", args.title)] : []),
            ...(args.parent === "data_source"
              ? [field("Properties", propertiesPreview(args.properties), PREVIEW_FIELD_CHARS)]
              : []),
            ...(args.markdown === undefined
              ? []
              : [field("Content", `${markdown.characters} characters`)]),
            field("Visible to", "everyone who can see the parent"),
          ],
          ...(markdown.body === undefined ? {} : { body: markdown.body }),
        }
      },
      async recheck(rawArgs, run) {
        const args = createInputOf(parseInput(CREATE_ARGS, rawArgs, "notion_create_page"))
        const shown = snapshotOf(ParentFactsSchema, run)
        const access = accessOf(run)
        if (args.parent === "page") {
          const now = await access.client.page(args.parentId, run.signal)
          return shown.kind === "page"
            ? samePage(shown.page, pageFacts(now))
            : { proceed: false, reason: "the parent kind changed" }
        }
        const now = await access.client.dataSource(args.parentId, run.signal)
        return shown.kind === "data_source"
          ? sameDataSource(shown.dataSource, dataSourceFacts(now))
          : { proceed: false, reason: "the parent kind changed" }
      },
      async execute(rawArgs, run) {
        const args = createInputOf(parseInput(CREATE_ARGS, rawArgs, "notion_create_page"))
        const access = accessOf(run)
        const parent =
          args.parent === "page" ? { page_id: args.parentId } : { data_source_id: args.parentId }
        const properties =
          args.parent === "page"
            ? json({ title: { title: richTextOf(args.title) } })
            : json(args.properties)
        const created = await access.client.createPage(
          {
            parent,
            properties,
            ...(args.markdown === undefined ? {} : { markdown: args.markdown }),
          },
          run.signal,
        )
        return {
          text: `Created page ${created.id}: "${pageTitle(created) || "(untitled)"}" (${created.url})`,
          data: pageSummary(created),
        }
      },
    }),
    schemaTool({
      name: "update_properties",
      description: `Change properties of a Notion page. Ask the user first. properties uses Notion's page property value shape. ${UNTRUSTED}`,
      inputSchema: {
        type: "object",
        properties: {
          page_id: { type: "string", description: "The page id." },
          properties: {
            type: "object",
            description: "Notion page property values keyed by name or id.",
          },
        },
        required: ["page_id", "properties"],
      },
      permission: { default: "ask" },
      exclusive: "write",
      maxResultChars: 64_000,
      snapshot: async (rawArgs, run) => {
        const args = parseInput(UPDATE_PROPERTIES_ARGS, rawArgs, "notion_update_properties")
        const page = await accessOf(run).client.page(args.page_id, run.signal)
        if (page.in_trash) throw new Error("the page is in the trash; restore it first")
        return {
          page: pageFacts(page),
          properties: propertySnapshot(page, Object.keys(args.properties)),
        }
      },
      preview: (rawArgs, snapshot) => {
        const args = parseInput(UPDATE_PROPERTIES_ARGS, rawArgs, "notion_update_properties")
        const shown = parseValue(ContentSnapshotSchema, snapshot ?? {}, "notion_update_properties")
        const current = shown.properties ?? {}
        return {
          title: "Change properties on this Notion page?",
          fields: [
            field("Page", `${shown.page.title || shown.page.id} · ${shown.page.url}`),
            ...propertyEntries(args.properties).flatMap(({ name, text }) => [
              field(`Current ${name}`, current[name] ?? "(not found)", PREVIEW_FIELD_CHARS),
              field(`New ${name}`, text, PREVIEW_FIELD_CHARS),
            ]),
          ],
        }
      },
      async recheck(rawArgs, run) {
        const args = parseInput(UPDATE_PROPERTIES_ARGS, rawArgs, "notion_update_properties")
        const shown = snapshotOf(ContentSnapshotSchema, run)
        const page = await accessOf(run).client.page(args.page_id, run.signal)
        const changed = samePage(shown.page, pageFacts(page))
        if (!changed.proceed) return changed
        const current = propertySnapshot(page, Object.keys(args.properties))
        if (Object.keys(current).some((key) => shown.properties?.[key] !== current[key])) {
          return {
            proceed: false,
            reason:
              "the property values changed since they were shown for approval; read them again",
          }
        }
        return { proceed: true }
      },
      async execute(rawArgs, run) {
        const args = parseInput(UPDATE_PROPERTIES_ARGS, rawArgs, "notion_update_properties")
        const updated = await accessOf(run).client.updatePage(
          args.page_id,
          { properties: json(args.properties) },
          run.signal,
        )
        return {
          text: `Updated properties on page ${updated.id}: "${pageTitle(updated) || "(untitled)"}"`,
          data: pageData(updated),
        }
      },
    }),
    archiveOrRestore("archive_page", true),
    archiveOrRestore("restore_page", false),
  ]
}

function archiveOrRestore(
  name: "archive_page" | "restore_page",
  archive: boolean,
): ConnectorTool<NotionAccess, undefined> {
  return tool({
    name,
    description: archive
      ? `Move a Notion page to the trash. Ask the user first. Notion cannot permanently delete a page through the API. ${UNTRUSTED}`
      : `Restore a Notion page from the trash. Ask the user first. Some top-level pages cannot be restored through the API. ${UNTRUSTED}`,
    parameters: { page_id: pageParameter },
    permission: { default: "ask" },
    exclusive: "write",
    maxResultChars: 64_000,
    snapshot: async (args, run) => {
      const page = await accessOf(run).client.page(args.page_id, run.signal)
      if (archive && page.in_trash) throw new Error("the page is already in the trash")
      if (!archive && !page.in_trash) throw new Error("the page is not in the trash")
      return { page: pageFacts(page) }
    },
    preview: (_args, snapshot) => {
      const shown = parseValue(PageSnapshotSchema, snapshot ?? {}, `notion_${name}`)
      return {
        title: archive ? "Move this Notion page to the trash?" : "Restore this Notion page?",
        fields: [
          field("Page", `${shown.page.title || "(untitled)"} · ${shown.page.url}`),
          field("Parent", `${shown.page.parentType} ${shown.page.parentId ?? ""}`),
          ...(archive
            ? [
                field(
                  "Note",
                  "Child pages go to the trash too. You can restore with notion_restore_page.",
                ),
              ]
            : [field("Note", "Everyone with access to the parent can see the page again.")]),
        ],
      }
    },
    async recheck(args, run) {
      const shown = snapshotOf(PageSnapshotSchema, run)
      const page = await accessOf(run).client.page(args.page_id, run.signal)
      const changed = samePage(shown.page, pageFacts(page))
      if (!changed.proceed) return changed
      return { proceed: true }
    },
    async execute(args, run) {
      const page = await accessOf(run).client.updatePage(
        args.page_id,
        { inTrash: archive },
        run.signal,
      )
      return {
        text: archive
          ? `Moved page ${page.id} to the trash: "${pageTitle(page) || "(untitled)"}"`
          : `Restored page ${page.id}: "${pageTitle(page) || "(untitled)"}"`,
        data: { page: pageSummary(page) },
      }
    },
  })
}
