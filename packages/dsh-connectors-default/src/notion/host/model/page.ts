import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { oneLine } from "../../../mail/library"
import type {
  NotionBlock,
  NotionComment,
  NotionDataSource,
  NotionPage,
  NotionUser,
} from "../notion/answers"
import { propertySummaryData, titleOfProperties } from "./properties"
import { snippet } from "./text"

type JsonObject = { readonly [key: string]: ConnectorJson }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export function parentOf(parent: unknown): { readonly type: string; readonly id: string | null } {
  if (!isRecord(parent)) return { type: "unknown", id: null }
  const type = typeof parent.type === "string" ? parent.type : "unknown"
  const id = typeof parent[type] === "string" ? parent[type] : null
  return { type, id }
}

export const pageTitle = (page: NotionPage) => oneLine(titleOfProperties(page.properties))

export const dataSourceTitle = (source: NotionDataSource) =>
  oneLine(source.title.map((item) => item.plain_text).join(""))

export const userName = (user: NotionUser) => oneLine(user.name ?? user.person?.email ?? user.id)

export function pageSummary(page: NotionPage): JsonObject {
  const parent = parentOf(page.parent)
  return {
    id: page.id,
    title: pageTitle(page),
    url: page.url,
    parent,
    createdTime: page.created_time,
    lastEditedTime: page.last_edited_time,
    inTrash: page.in_trash,
    ...(page.created_by === undefined ? {} : { createdBy: page.created_by.id }),
    ...(page.last_edited_by === undefined ? {} : { lastEditedBy: page.last_edited_by.id }),
  }
}

export function pageData(page: NotionPage): JsonObject {
  return {
    ...pageSummary(page),
    properties: propertySummaryData(page.properties),
  }
}

export function pageLine(page: NotionPage): string {
  return `- page ${page.id}: ${snippet(pageTitle(page) || "(untitled)", 300)} · ${page.in_trash ? "in trash" : "active"} · edited ${page.last_edited_time} · ${page.url}`
}

export function dataSourceSummary(source: NotionDataSource): JsonObject {
  return {
    id: source.id,
    title: dataSourceTitle(source),
    parent: parentOf(source.parent),
    lastEditedTime: source.last_edited_time,
    inTrash: source.in_trash,
  }
}

export function dataSourceLine(source: NotionDataSource): string {
  const parent = parentOf(source.parent)
  return `- data_source ${source.id}: ${snippet(dataSourceTitle(source) || "(untitled)", 300)} · database ${parent.id ?? "unknown"}`
}

export function blockSummary(block: NotionBlock): string {
  const content = isRecord(block[block.type]) ? (block[block.type] as Record<string, unknown>) : {}
  const text = blockTextOf(block.type, content)
  return `${block.type}${text === "" ? "" : `: ${text}`}`
}

export function blockTextOf(type: string, content: Record<string, unknown>): string {
  const rich = content.rich_text
  if (Array.isArray(rich)) {
    return oneLine(
      rich
        .map((item) =>
          isRecord(item) && typeof item.plain_text === "string" ? item.plain_text : "",
        )
        .join(""),
    )
  }
  if (typeof content.title === "string") return oneLine(content.title)
  if (typeof content.url === "string") return oneLine(content.url)
  if (Array.isArray(content.cells)) {
    return content.cells
      .map((cell) =>
        Array.isArray(cell)
          ? cell
              .map((item) =>
                isRecord(item) && typeof item.plain_text === "string" ? item.plain_text : "",
              )
              .join("")
          : "",
      )
      .join(" | ")
  }
  if (typeof content.expression === "string") return content.expression
  if (type === "to_do" && typeof content.checked === "boolean") {
    return content.checked ? "checked" : "unchecked"
  }
  return ""
}

export function blockData(block: NotionBlock): JsonObject {
  const content = isRecord(block[block.type]) ? (block[block.type] as Record<string, unknown>) : {}
  const checked =
    block.type === "to_do" && typeof content.checked === "boolean" ? content.checked : null
  return {
    id: block.id,
    type: block.type,
    text: blockTextOf(block.type, content),
    ...(checked === null ? {} : { checked }),
    hasChildren: block.has_children,
    inTrash: block.in_trash,
    lastEditedTime: block.last_edited_time,
    parent: parentOf(block.parent),
  }
}

export function commentLine(comment: NotionComment): string {
  const author = comment.display_name?.resolved_name ?? comment.created_by?.id ?? "someone"
  const text = comment.rich_text.map((item) => item.plain_text).join("")
  const parent = comment.parent
  const parentText =
    typeof parent.page_id === "string"
      ? `page ${parent.page_id}`
      : typeof parent.block_id === "string"
        ? `block ${parent.block_id}`
        : "unknown"
  return `- ${comment.id} · ${parentText} · discussion ${comment.discussion_id} · by ${author} at ${comment.created_time}: ${oneLine(text)}`
}

export function commentData(comment: NotionComment): JsonObject {
  return {
    id: comment.id,
    discussionId: comment.discussion_id,
    parent: parentOf(comment.parent),
    author: comment.display_name?.resolved_name ?? comment.created_by?.id ?? null,
    createdTime: comment.created_time,
    updatedTime: comment.last_edited_time,
    text: comment.rich_text.map((item) => item.plain_text).join(""),
  }
}

export function userData(user: NotionUser): JsonObject {
  return {
    id: user.id,
    type: user.type,
    name: user.name ?? null,
    ...(user.person?.email === undefined ? {} : { email: user.person.email }),
  }
}
