import type { ConnectorRun } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import type { NotionAccess } from "../access"
import type { NotionBlock, NotionDataSource, NotionPage } from "../notion/answers"
import { blockSummary, blockTextOf, dataSourceTitle, pageTitle, parentOf } from "./page"
import { propertyEntries } from "./properties"

export const PageFactsSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  parentType: z.string(),
  parentId: z.string().nullable(),
  lastEditedTime: z.string(),
  inTrash: z.boolean(),
})

export type PageFacts = z.infer<typeof PageFactsSchema>

export const DataSourceFactsSchema = z.object({
  id: z.string(),
  title: z.string(),
  parentType: z.string(),
  parentId: z.string().nullable(),
  lastEditedTime: z.string(),
  inTrash: z.boolean(),
})

export type DataSourceFacts = z.infer<typeof DataSourceFactsSchema>

export const ParentFactsSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("page"), page: PageFactsSchema }),
  z.object({ kind: z.literal("data_source"), dataSource: DataSourceFactsSchema }),
])

export type ParentFacts = z.infer<typeof ParentFactsSchema>

export const BlockFactsSchema = z.object({
  id: z.string(),
  type: z.string(),
  summary: z.string(),
  text: z.string(),
  checked: z.boolean().nullable(),
  hasChildren: z.boolean(),
  parentType: z.string(),
  parentId: z.string().nullable(),
  lastEditedTime: z.string(),
  inTrash: z.boolean(),
})

export type BlockFacts = z.infer<typeof BlockFactsSchema>

export const PageSnapshotSchema = z.object({ page: PageFactsSchema })
export const BlockSnapshotSchema = z.object({ block: BlockFactsSchema })

export const ContentSnapshotSchema = z.object({
  page: PageFactsSchema,
  properties: z.record(z.string(), z.string().nullable()).optional(),
})

export const CommentTargetSchema = z.object({
  kind: z.enum(["page", "block", "discussion"]),
  id: z.string(),
  title: z.string().nullable(),
  url: z.string().nullable(),
  summary: z.string().nullable(),
  inTrash: z.boolean().nullable(),
})

export const CommentSnapshotSchema = z.object({ target: CommentTargetSchema })

export function pageFacts(page: NotionPage): PageFacts {
  const parent = parentOf(page.parent)
  return {
    id: page.id,
    title: pageTitle(page),
    url: page.url,
    parentType: parent.type,
    parentId: parent.id,
    lastEditedTime: page.last_edited_time,
    inTrash: page.in_trash,
  }
}

export function dataSourceFacts(source: NotionDataSource): DataSourceFacts {
  const parent = parentOf(source.parent)
  return {
    id: source.id,
    title: dataSourceTitle(source),
    parentType: parent.type,
    parentId: parent.id,
    lastEditedTime: source.last_edited_time,
    inTrash: source.in_trash,
  }
}

export function pageParentFacts(page: NotionPage): ParentFacts {
  return { kind: "page", page: pageFacts(page) }
}

export function dataSourceParentFacts(source: NotionDataSource): ParentFacts {
  return { kind: "data_source", dataSource: dataSourceFacts(source) }
}

export function blockFacts(block: NotionBlock): BlockFacts {
  const content =
    typeof block[block.type] === "object" && block[block.type] !== null
      ? (block[block.type] as Record<string, unknown>)
      : {}
  const parent = parentOf(block.parent)
  const checked =
    block.type === "to_do" && typeof content.checked === "boolean" ? content.checked : null
  return {
    id: block.id,
    type: block.type,
    summary: blockSummary(block),
    text: blockTextOf(block.type, content),
    checked,
    hasChildren: block.has_children,
    parentType: parent.type,
    parentId: parent.id,
    lastEditedTime: block.last_edited_time,
    inTrash: block.in_trash,
  }
}

export function propertySnapshot(
  page: NotionPage,
  wanted: readonly string[],
): Record<string, string | null> {
  const entries = propertyEntries(page.properties)
  const byName = new Map(entries.map((entry) => [entry.name, entry.text]))
  const byId = new Map(
    entries.flatMap((entry) => {
      if (typeof entry.value !== "object" || entry.value === null) return []
      const id = (entry.value as { id?: unknown }).id
      return typeof id === "string" ? [[id, entry.text] as const] : []
    }),
  )
  return Object.fromEntries(
    wanted.map((name) => [name, byName.get(name) ?? byId.get(name) ?? null]),
  )
}

export function snapshotOf<S extends z.ZodType>(
  schema: S,
  run: ConnectorRun<NotionAccess, undefined>,
): z.infer<S> {
  const snapshot = run.trigger.kind === "approval" ? run.trigger.snapshot : undefined
  const result = schema.safeParse(snapshot)
  if (!result.success) {
    throw new Error("this tool needs the snapshot from its approval")
  }
  return result.data
}

export function samePage(
  shown: PageFacts,
  now: PageFacts,
): { readonly proceed: true } | { readonly proceed: false; readonly reason: string } {
  if (shown.lastEditedTime !== now.lastEditedTime || shown.inTrash !== now.inTrash) {
    return {
      proceed: false,
      reason: "the page changed since it was shown for approval; read it again",
    }
  }
  return { proceed: true }
}

export function sameDataSource(
  shown: DataSourceFacts,
  now: DataSourceFacts,
): { readonly proceed: true } | { readonly proceed: false; readonly reason: string } {
  if (shown.lastEditedTime !== now.lastEditedTime || shown.inTrash !== now.inTrash) {
    return {
      proceed: false,
      reason: "the data source changed since it was shown for approval; read it again",
    }
  }
  return { proceed: true }
}

export function sameBlock(
  shown: BlockFacts,
  now: BlockFacts,
): { readonly proceed: true } | { readonly proceed: false; readonly reason: string } {
  if (
    shown.lastEditedTime !== now.lastEditedTime ||
    shown.inTrash !== now.inTrash ||
    shown.type !== now.type ||
    shown.text !== now.text ||
    shown.checked !== now.checked
  ) {
    return {
      proceed: false,
      reason: "the block changed since it was shown for approval; read it again",
    }
  }
  return { proceed: true }
}
