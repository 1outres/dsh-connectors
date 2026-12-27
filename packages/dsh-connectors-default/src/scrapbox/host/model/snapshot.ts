import type { ConnectorPreview } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import type { RawChange, ScrapboxLine, ScrapboxPreview } from "../scrapbox/answers"

const RawInsertSchema = z.object({
  _insert: z.string(),
  lines: z.object({ id: z.string(), text: z.string() }),
})

const RawUpdateSchema = z.object({
  _update: z.string(),
  lines: z.object({ text: z.string() }),
})

const RawDeleteSchema = z.object({ _delete: z.string() })

const RawPageDeleteSchema = z.object({ deleted: z.literal(true) })

const RawChangeSchema: z.ZodType<RawChange> = z.union([
  RawInsertSchema,
  RawUpdateSchema,
  RawDeleteSchema,
  RawPageDeleteSchema,
])

export const ApprovedPagePreviewSchema = z.object({
  title: z.string(),
  commitId: z.string().optional(),
  persistent: z.boolean().optional(),
  lines: z.array(z.object({ id: z.string(), text: z.string() })),
})

export const ApprovedPreviewSchema = z.object({
  pageDelete: z.boolean(),
  pagePreview: ApprovedPagePreviewSchema.optional(),
})

export const WriteCountsSchema = z.object({
  added: z.number(),
  updated: z.number(),
  removed: z.number(),
})

export const WriteSnapshotSchema = z.object({
  version: z.literal(1),
  action: z.enum(["create", "append", "insert", "replace", "delete"]),
  project: z.string(),
  title: z.string(),
  url: z.string(),
  pageId: z.string().optional(),
  commitId: z.string().optional(),
  changes: z.array(RawChangeSchema),
  previewId: z.string(),
  expireAt: z.string(),
  approved: ApprovedPreviewSchema,
  counts: WriteCountsSchema,
  body: z.string(),
})

export type WriteAction = z.infer<typeof WriteSnapshotSchema>["action"]
export type WriteCounts = z.infer<typeof WriteCountsSchema>
export type ApprovedPagePreview = z.infer<typeof ApprovedPagePreviewSchema>
export type ApprovedPreview = z.infer<typeof ApprovedPreviewSchema>
export type WriteSnapshot = z.infer<typeof WriteSnapshotSchema>

const BODY_CHARS = 32_000

function bounded(lines: readonly string[]): string {
  const kept: string[] = []
  let length = 0
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const added = line.length + (kept.length === 0 ? 0 : 1)
    if (length + added > BODY_CHARS) {
      return [...kept, `... (${lines.length - index} more lines not shown)`].join("\n")
    }
    kept.push(line)
    length += added
  }
  return kept.join("\n")
}

const inserted = (changes: readonly RawChange[]): readonly string[] =>
  changes.flatMap((change) => ("_insert" in change ? [change.lines.text] : []))

export function createBody(changes: readonly RawChange[]): string {
  return bounded(inserted(changes).map((text) => `+ ${text}`))
}

export function appendBody(changes: readonly RawChange[]): string {
  return bounded(inserted(changes).map((text) => `+ ${text}`))
}

export function insertBody(
  pageLines: readonly ScrapboxLine[],
  after: number,
  changes: readonly RawChange[],
): string {
  const previous = pageLines[after - 1]
  return bounded([
    `after: ${oneLine(previous?.text ?? "")}`,
    ...inserted(changes).map((text) => `+ ${text}`),
  ])
}

export function replaceBody(
  pageLines: readonly ScrapboxLine[],
  changes: readonly RawChange[],
): string {
  const before = new Map(pageLines.map((line) => [line.id, line.text]))
  const lines: string[] = []
  for (const change of changes) {
    if ("_update" in change) {
      lines.push(`- ${before.get(change._update) ?? ""}`, `+ ${change.lines.text}`)
    } else if ("_delete" in change) {
      lines.push(`- ${before.get(change._delete) ?? ""}`)
    } else if ("_insert" in change) {
      lines.push(`+ ${change.lines.text}`)
    }
  }
  return bounded(lines)
}

export function deletePageBody(pageLines: readonly ScrapboxLine[]): string {
  return `Delete the page and its ${pageLines.length} lines. This cannot be undone.`
}

export function approvedOf(preview: ScrapboxPreview): ApprovedPreview {
  if (preview.pageDelete === true) return { pageDelete: true }
  const page = preview.pagePreview
  if (page === undefined || page === null) return { pageDelete: false }
  const lines = (page.lines ?? []).map((line) => ({ id: line.id, text: line.text }))
  return {
    pageDelete: false,
    pagePreview: {
      title: page.title ?? lines[0]?.text ?? "",
      ...(page.commitId === undefined ? {} : { commitId: page.commitId }),
      ...(page.persistent === undefined ? {} : { persistent: page.persistent }),
      lines,
    },
  }
}

export function sameApprovedPreview(
  left: ApprovedPreview,
  right: ApprovedPreview,
  action: WriteAction,
): boolean {
  if (left.pageDelete !== right.pageDelete) return false
  if (left.pageDelete) return true
  if (left.pagePreview === undefined || right.pagePreview === undefined) {
    return left.pagePreview === right.pagePreview
  }
  if (left.pagePreview.title !== right.pagePreview.title) return false
  if (left.pagePreview.persistent !== right.pagePreview.persistent) return false
  if (action !== "create" && left.pagePreview.commitId !== right.pagePreview.commitId) {
    return false
  }
  if (left.pagePreview.lines.length !== right.pagePreview.lines.length) return false
  return left.pagePreview.lines.every((line, index) => {
    const other = right.pagePreview?.lines[index]
    return other !== undefined && line.id === other.id && line.text === other.text
  })
}

export function snapshotOf(value: unknown): WriteSnapshot {
  if (value === undefined) throw new Error("the approval has no Cosense preview")
  const checked = WriteSnapshotSchema.safeParse(value)
  if (!checked.success) {
    throw new Error(`the approval's Cosense preview is not valid: ${checked.error.message}`)
  }
  return checked.data
}

function previewTitle(action: WriteAction): string {
  switch (action) {
    case "create":
      return "Create this Cosense page?"
    case "append":
      return "Add lines to this Cosense page?"
    case "insert":
      return "Insert lines into this Cosense page?"
    case "replace":
      return "Replace the text of this Cosense page?"
    case "delete":
      return "Delete this Cosense page?"
  }
}

function changeSummary(action: WriteAction, counts: WriteCounts): string {
  switch (action) {
    case "create":
      return `new page, ${counts.added} lines`
    case "append":
      return `add ${counts.added} lines`
    case "insert":
      return `insert ${counts.added} lines`
    case "replace":
      return `${counts.added} added, ${counts.updated} changed, ${counts.removed} removed`
    case "delete":
      return `delete the page (${counts.removed} lines)`
  }
}

export function previewOfSnapshot(value: unknown): ConnectorPreview {
  const snapshot = snapshotOf(value)
  return {
    title: previewTitle(snapshot.action),
    fields: [
      { label: "Project", value: oneLine(snapshot.project) },
      { label: "Page", value: oneLine(snapshot.title) },
      { label: "URL", value: snapshot.url },
      { label: "Change", value: changeSummary(snapshot.action, snapshot.counts) },
    ],
    body: snapshot.body,
  }
}
