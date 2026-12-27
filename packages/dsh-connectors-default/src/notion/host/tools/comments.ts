import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import type { NotionAccess } from "../access"
import { accessOf } from "../access"
import { PREVIEW_BODY_CHARS } from "../model/limits"
import { blockSummary, commentData, pageTitle } from "../model/page"
import { CommentSnapshotSchema, snapshotOf } from "../model/snapshots"
import {
  field,
  markdownBody,
  optionalBlockParameter,
  optionalPageParameter,
  parseValue,
  tool,
  UNTRUSTED,
} from "./kit"

function targetOf(args: {
  readonly page_id?: string
  readonly block_id?: string
  readonly discussion_id?: string
}): { readonly kind: "page" | "block" | "discussion"; readonly id: string } {
  const chosen = [
    ...(args.page_id === undefined ? [] : [{ kind: "page" as const, id: args.page_id.trim() }]),
    ...(args.block_id === undefined ? [] : [{ kind: "block" as const, id: args.block_id.trim() }]),
    ...(args.discussion_id === undefined
      ? []
      : [{ kind: "discussion" as const, id: args.discussion_id.trim() }]),
  ]
  if (chosen.length !== 1) {
    throw new Error("give exactly one of page_id, block_id and discussion_id")
  }
  const target = chosen[0]
  if (target === undefined || target.id === "") throw new Error("the target id must not be blank")
  return target
}

export function commentTools(): ConnectorTool<NotionAccess, undefined>[] {
  return [
    tool({
      name: "add_comment",
      description: `Add a comment to a Notion page, a block, or an existing discussion. Ask the user first. Comment Markdown supports inline formatting only. ${UNTRUSTED}`,
      parameters: {
        page_id: optionalPageParameter,
        block_id: optionalBlockParameter,
        discussion_id: { type: "string", description: "The discussion to reply to." },
        markdown: { type: "string", required: true, description: "The comment text." },
      },
      permission: { default: "ask" },
      exclusive: "write",
      maxResultChars: 64_000,
      snapshot: async (args, run) => {
        const target = targetOf(args)
        if (args.markdown.trim() === "") throw new Error("markdown must not be blank")
        const access = accessOf(run)
        if (target.kind === "discussion") {
          return {
            target: {
              kind: "discussion" as const,
              id: target.id,
              title: null,
              url: null,
              summary: null,
              inTrash: null,
            },
          }
        }
        if (target.kind === "page") {
          const page = await access.client.page(target.id, run.signal)
          if (page.in_trash) throw new Error("the page is in the trash; restore it first")
          return {
            target: {
              kind: "page" as const,
              id: page.id,
              title: pageTitle(page),
              url: page.url,
              summary: null,
              inTrash: page.in_trash,
            },
          }
        }
        const block = await access.client.block(target.id, run.signal)
        if (block.in_trash) throw new Error("the block is in the trash")
        return {
          target: {
            kind: "block" as const,
            id: block.id,
            title: null,
            url: null,
            summary: blockSummary(block),
            inTrash: block.in_trash,
          },
        }
      },
      preview: (args, snapshot) => {
        targetOf(args)
        const shown = parseValue(CommentSnapshotSchema, snapshot ?? {}, "notion_add_comment")
        const comment = markdownBody(args.markdown, PREVIEW_BODY_CHARS)
        return {
          title: "Add this comment in Notion?",
          fields: [
            field(
              "Target",
              shown.target.kind === "page"
                ? `page ${shown.target.title ?? shown.target.id}`
                : shown.target.kind === "block"
                  ? `block ${shown.target.id}: ${shown.target.summary ?? ""}`
                  : `discussion ${shown.target.id}`,
            ),
            field("Visible to", "everyone who can see the target"),
            field("Note", "Notion may notify people mentioned in the comment."),
          ],
          ...(comment.body === undefined ? {} : { body: comment.body }),
        }
      },
      async recheck(args, run) {
        const target = targetOf(args)
        const shown = snapshotOf(CommentSnapshotSchema, run)
        if (shown.target.kind !== target.kind || shown.target.id !== target.id) {
          return { proceed: false, reason: "the comment target changed" }
        }
        if (target.kind === "discussion") return { proceed: true }
        const access = accessOf(run)
        if (target.kind === "page") {
          const page = await access.client.page(target.id, run.signal)
          return page.in_trash
            ? { proceed: false, reason: "the page went to the trash; read it again" }
            : { proceed: true }
        }
        const block = await access.client.block(target.id, run.signal)
        return block.in_trash
          ? { proceed: false, reason: "the block went to the trash; read it again" }
          : { proceed: true }
      },
      async execute(args, run) {
        const target = targetOf(args)
        const created = await accessOf(run).client.createComment(
          {
            ...(target.kind === "page"
              ? { parent: { page_id: target.id } }
              : target.kind === "block"
                ? { parent: { block_id: target.id } }
                : { discussionId: target.id }),
            markdown: args.markdown,
          },
          run.signal,
        )
        return {
          text: `Added comment ${created.id} to ${target.kind} ${target.id}.`,
          data: { comment: commentData(created) },
        }
      },
    }),
  ]
}
