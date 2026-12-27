import type { ConnectorJson, ConnectorTool } from "@loutres/dsh-connectors/contract"
import { json, oneLine } from "../../../mail/library"
import type { NotionAccess } from "../access"
import { accessOf } from "../access"
import { MAX_BLOCK_TEXT_CHARS, PREVIEW_BODY_CHARS } from "../model/limits"
import { blockSummary } from "../model/page"
import { richTextOf } from "../model/rich-text"
import {
  BlockSnapshotSchema,
  blockFacts,
  PageSnapshotSchema,
  pageFacts,
  sameBlock,
  samePage,
  snapshotOf,
} from "../model/snapshots"
import type { NotionBlock } from "../notion/answers"
import {
  blockParameter,
  field,
  markdownBody,
  pageParameter,
  parseValue,
  tool,
  UNTRUSTED,
} from "./kit"

const POSITIONS = ["end", "start", "after", "before"] as const

function appendOf(args: {
  readonly markdown: string
  readonly position?: (typeof POSITIONS)[number]
  readonly anchor?: string
}): {
  readonly markdown: string
  readonly position: (typeof POSITIONS)[number]
  readonly anchor: string | undefined
} {
  const position = args.position ?? "end"
  if (args.markdown.trim() === "") throw new Error("markdown must not be blank")
  if (position === "after" || position === "before") {
    if (args.anchor === undefined || args.anchor.trim() === "") {
      throw new Error(`anchor is needed for position ${position}`)
    }
    return { markdown: args.markdown, position, anchor: args.anchor }
  }
  if (args.anchor !== undefined) {
    throw new Error("anchor is only for position after or before")
  }
  return { markdown: args.markdown, position, anchor: undefined }
}

function editsOf(args: {
  readonly edits: readonly {
    readonly old_str: string
    readonly new_str: string
    readonly replace_all_matches?: boolean
  }[]
}) {
  if (args.edits.length === 0 || args.edits.length > 100) {
    throw new Error("edits must have 1 to 100 items")
  }
  for (const edit of args.edits) {
    if (edit.old_str === "") throw new Error("every old_str must not be empty")
  }
  return args.edits
}

function textContent(block: NotionBlock): Record<string, unknown> {
  const value = block[block.type]
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function supportsText(block: NotionBlock): boolean {
  return Array.isArray(textContent(block).rich_text)
}

function blockBody(
  block: NotionBlock,
  text: string | undefined,
  checked: boolean | undefined,
): ConnectorJson {
  const content: Record<string, ConnectorJson> = {}
  if (text !== undefined) content.rich_text = json(richTextOf(text))
  if (checked !== undefined) content.checked = checked
  return json({ type: block.type, [block.type]: content })
}

function warningsText(
  warnings: readonly { readonly code: string; readonly message: string }[] | undefined,
) {
  if (warnings === undefined || warnings.length === 0) return ""
  return `\nWarnings from Notion:\n${warnings.map((warning) => `- ${warning.code}: ${warning.message}`).join("\n")}`
}

export function contentTools(): ConnectorTool<NotionAccess, undefined>[] {
  return [
    tool({
      name: "append_blocks",
      description: `Add Notion-flavored Markdown to a page as blocks, at the end, at the start, or next to an anchor from notion_get_page_markdown. Ask the user first. ${UNTRUSTED}`,
      parameters: {
        page_id: pageParameter,
        markdown: { type: "string", required: true, description: "The Markdown to add." },
        position: {
          type: "string",
          enum: POSITIONS,
          description: "end (default), start, after an anchor, or before an anchor.",
        },
        anchor: {
          type: "string",
          description: "The exact Markdown line to insert next to, for after or before.",
        },
      },
      permission: { default: "ask" },
      exclusive: "write",
      maxResultChars: 64_000,
      snapshot: async (args, run) => {
        appendOf(args)
        const page = await accessOf(run).client.page(args.page_id, run.signal)
        if (page.in_trash) throw new Error("the page is in the trash; restore it first")
        return { page: pageFacts(page) }
      },
      preview: (args, snapshot) => {
        const input = appendOf(args)
        const shown = parseValue(PageSnapshotSchema, snapshot ?? {}, "notion_append_blocks")
        const content = markdownBody(input.markdown, PREVIEW_BODY_CHARS)
        return {
          title: "Add content to this Notion page?",
          fields: [
            field("Page", `${shown.page.title || "(untitled)"} · ${shown.page.url}`),
            field(
              "Position",
              input.anchor === undefined
                ? input.position
                : `${input.position}: ${oneLine(input.anchor)}`,
            ),
            field("Content", `${content.characters} characters`),
          ],
          ...(content.body === undefined ? {} : { body: content.body }),
        }
      },
      async recheck(args, run) {
        appendOf(args)
        const shown = snapshotOf(PageSnapshotSchema, run)
        const page = await accessOf(run).client.page(args.page_id, run.signal)
        const changed = samePage(shown.page, pageFacts(page))
        if (!changed.proceed) return changed
        return { proceed: true }
      },
      async execute(args, run) {
        const input = appendOf(args)
        const position =
          input.position === "end"
            ? { type: "end" as const }
            : input.position === "start"
              ? { type: "start" as const }
              : {
                  type: `${input.position}_content` as "after_content" | "before_content",
                  anchor: input.anchor ?? "",
                }
        const result = await accessOf(run).client.updatePageMarkdown(
          args.page_id,
          { kind: "insert", markdown: input.markdown, position },
          run.signal,
        )
        return {
          text: `Added content to page ${result.id}.${warningsText(result.warnings)}`,
          data: {
            id: result.id,
            ...(result.warnings === undefined ? {} : { warnings: result.warnings }),
          },
        }
      },
    }),
    tool({
      name: "update_content",
      description: `Replace exact Markdown strings in a Notion page. Edits that miss come back in warnings. Ask the user first. ${UNTRUSTED}`,
      parameters: {
        page_id: pageParameter,
        edits: {
          type: "array",
          required: true,
          description: "1 to 100 search-and-replace operations.",
          items: {
            type: "object",
            additionalProperties: false,
            properties: {
              old_str: {
                type: "string",
                required: true,
                description: "Exact Markdown to replace.",
              },
              new_str: { type: "string", required: true, description: "Its replacement." },
              replace_all_matches: {
                type: "boolean",
                description: "Replace every match; default false.",
              },
            },
          },
        },
        allow_deleting_content: {
          type: "boolean",
          description: "Allow removing child pages or databases; default false.",
        },
      },
      permission: { default: "ask" },
      exclusive: "write",
      maxResultChars: 64_000,
      snapshot: async (args, run) => {
        editsOf(args)
        const page = await accessOf(run).client.page(args.page_id, run.signal)
        if (page.in_trash) throw new Error("the page is in the trash; restore it first")
        return { page: pageFacts(page) }
      },
      preview: (args, snapshot) => {
        const edits = editsOf(args)
        const shown = parseValue(PageSnapshotSchema, snapshot ?? {}, "notion_update_content")
        return {
          title: "Replace content in this Notion page?",
          fields: [
            field("Page", `${shown.page.title || "(untitled)"} · ${shown.page.url}`),
            ...edits
              .slice(0, 10)
              .flatMap((edit, index) => [
                field(`Old ${index + 1}`, edit.old_str, 200),
                field(`New ${index + 1}`, edit.new_str, 200),
              ]),
            ...(edits.length > 10 ? [field("More edits", `${edits.length - 10} more`)] : []),
            ...(args.allow_deleting_content === true
              ? [field("Note", "This edit may remove child pages or databases.")]
              : []),
          ],
        }
      },
      async recheck(args, run) {
        editsOf(args)
        const shown = snapshotOf(PageSnapshotSchema, run)
        const page = await accessOf(run).client.page(args.page_id, run.signal)
        return samePage(shown.page, pageFacts(page))
      },
      async execute(args, run) {
        const edits = editsOf(args)
        const result = await accessOf(run).client.updatePageMarkdown(
          args.page_id,
          {
            kind: "update",
            edits: edits.map((edit) => ({
              old_str: edit.old_str,
              new_str: edit.new_str,
              ...(edit.replace_all_matches === undefined
                ? {}
                : { replace_all_matches: edit.replace_all_matches }),
            })),
            ...(args.allow_deleting_content === undefined
              ? {}
              : { allowDeletingContent: args.allow_deleting_content }),
          },
          run.signal,
        )
        return {
          text: `Changed content on page ${result.id}.${warningsText(result.warnings)}`,
          data: {
            id: result.id,
            ...(result.warnings === undefined ? {} : { warnings: result.warnings }),
          },
        }
      },
    }),
    tool({
      name: "update_block",
      description: `Change the plain text or the checked state of one Notion block. Ask the user first. Use notion_update_content for formatted Markdown. Child pages and databases cannot be changed here. ${UNTRUSTED}`,
      parameters: {
        block_id: blockParameter,
        text: { type: "string", description: "New plain text for a block with rich text." },
        checked: { type: "boolean", description: "New checked state for a to_do block." },
      },
      permission: { default: "ask" },
      exclusive: "write",
      maxResultChars: 64_000,
      snapshot: async (args, run) => {
        if (args.text === undefined && args.checked === undefined) {
          throw new Error("give text or checked")
        }
        if (args.text !== undefined && args.text.length > MAX_BLOCK_TEXT_CHARS) {
          throw new Error(`text is longer than ${MAX_BLOCK_TEXT_CHARS} characters`)
        }
        const block = await accessOf(run).client.block(args.block_id, run.signal)
        if (block.in_trash) throw new Error("the block is in the trash")
        if (block.type === "child_page" || block.type === "child_database") {
          throw new Error(
            "page and database blocks are changed with notion_update_properties or notion_archive_page",
          )
        }
        if (block.inTrash) throw new Error("the block is in the trash")
        if (args.text !== undefined && !supportsText(block)) {
          throw new Error(`a ${block.type} block has no text to change`)
        }
        if (args.checked !== undefined && block.type !== "to_do") {
          throw new Error("checked is only for a to_do block")
        }
        if (args.text !== undefined && !supportsText(block)) {
          throw new Error(`a ${block.type} block has no text to change`)
        }
        if (args.checked !== undefined && block.type !== "to_do") {
          throw new Error("checked is only for a to_do block")
        }
        return { block: blockFacts(block) }
      },
      preview: (args, snapshot) => {
        const shown = parseValue(BlockSnapshotSchema, snapshot ?? {}, "notion_update_block")
        return {
          title: "Change this Notion block?",
          fields: [
            field("Block", `${shown.block.type} ${shown.block.id}`),
            field("Parent", `${shown.block.parentType} ${shown.block.parentId ?? ""}`),
            ...(args.text === undefined
              ? []
              : [field("Current text", shown.block.text, 200), field("New text", args.text, 200)]),
            ...(args.checked === undefined
              ? []
              : [
                  field("Current checked", String(shown.block.checked)),
                  field("New checked", String(args.checked)),
                ]),
          ],
        }
      },
      async recheck(args, run) {
        const shown = snapshotOf(BlockSnapshotSchema, run)
        const block = await accessOf(run).client.block(args.block_id, run.signal)
        return sameBlock(shown.block, blockFacts(block))
      },
      async execute(args, run) {
        const access = accessOf(run)
        const block = await access.client.block(args.block_id, run.signal)
        if (block.type === "child_page" || block.type === "child_database") {
          throw new Error(
            "page and database blocks are changed with notion_update_properties or notion_archive_page",
          )
        }
        const updated = await access.client.updateBlock(
          args.block_id,
          blockBody(block, args.text, args.checked),
          run.signal,
        )
        return {
          text: `Updated block ${updated.id}: ${blockSummary(updated)}`,
          data: { id: updated.id, type: updated.type },
        }
      },
    }),
    tool({
      name: "delete_block",
      description: `Move one Notion block to the trash. Its children go too. Ask the user first. Page and database blocks are refused; use notion_archive_page for pages. ${UNTRUSTED}`,
      parameters: { block_id: blockParameter },
      permission: { default: "ask" },
      exclusive: "write",
      maxResultChars: 64_000,
      snapshot: async (args, run) => {
        const block = await accessOf(run).client.block(args.block_id, run.signal)
        if (block.in_trash) throw new Error("the block is already in the trash")
        if (block.type === "child_page" || block.type === "child_database") {
          throw new Error(
            "page and database blocks are not deleted here; use notion_archive_page for pages",
          )
        }
        return { block: blockFacts(block) }
      },
      preview: (_args, snapshot) => {
        const shown = parseValue(BlockSnapshotSchema, snapshot ?? {}, "notion_delete_block")
        return {
          title: "Move this Notion block to the trash?",
          fields: [
            field("Block", `${shown.block.type} ${shown.block.id} · ${shown.block.summary}`),
            field("Parent", `${shown.block.parentType} ${shown.block.parentId ?? ""}`),
            ...(shown.block.hasChildren
              ? [
                  field(
                    "Note",
                    "Its children go to the trash too. This connector cannot restore them.",
                  ),
                ]
              : [field("Note", "This connector cannot restore the block.")]),
          ],
        }
      },
      async recheck(args, run) {
        const shown = snapshotOf(BlockSnapshotSchema, run)
        const block = await accessOf(run).client.block(args.block_id, run.signal)
        return sameBlock(shown.block, blockFacts(block))
      },
      async execute(args, run) {
        const block = await accessOf(run).client.deleteBlock(args.block_id, run.signal)
        return {
          text: `Moved block ${block.id} to the trash.`,
          data: { id: block.id, inTrash: true },
        }
      },
    }),
  ]
}
