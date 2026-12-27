import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import type { LinearAccess } from "../access"
import { accessOf } from "../access"
import { IssueSummarySchema } from "../linear/answers"
import { mentionFields } from "../model/mentions"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import { commentData, issueHeadline, issueSummaryData } from "../model/text"
import { requiredText, tool } from "./kit"

const CommentSnapshotSchema = z
  .object({
    issue: IssueSummarySchema,
  })
  .strip()

export function commentTools(): ConnectorTool<LinearAccess, undefined>[] {
  return [
    tool({
      name: "add_comment",
      description: `Add a comment to a Linear issue. Asks the user first. Linear notifies the issue's subscribers and the people mentioned in the comment.`,
      parameters: {
        issue: { type: "string", required: true, description: "The issue UUID or identifier." },
        body: { type: "string", required: true, description: "The comment in Markdown." },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        requiredText(args.issue, "issue")
        requiredText(args.body, "body")
        const issue = await accessOf(run).client.issue(
          requiredText(args.issue, "issue"),
          run.signal,
        )
        return { issue: issueSummaryData(issue) }
      },
      preview(args, snapshot) {
        const shown = snapshotOf(CommentSnapshotSchema, snapshot)
        return {
          title: "Add a comment to this Linear issue?",
          fields: [
            { label: "Issue", value: issueHeadline(shown.issue) },
            {
              label: "Team",
              value: `${oneLine(shown.issue.team.name)} (${shown.issue.team.visibility})`,
            },
            ...mentionFields(args.body),
            {
              label: "Notifies",
              value:
                "Linear notifies the issue's subscribers and the people mentioned in the comment.",
            },
          ],
          body: args.body,
        }
      },
      async recheck(_args, run) {
        const shown = shownSnapshot(CommentSnapshotSchema, run)
        const issue = await accessOf(run).client.issue(shown.issue.id, run.signal)
        if (
          issue.team.id !== shown.issue.team.id ||
          issue.team.visibility !== shown.issue.team.visibility ||
          issue.archivedAt !== shown.issue.archivedAt ||
          (issue.trashed ?? false) !== (shown.issue.trashed ?? false)
        ) {
          return {
            proceed: false,
            reason: "who can see the issue changed since it was shown for approval",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const shown = approvedSnapshot(CommentSnapshotSchema, run)
        const issueId = shown?.issue.id ?? requiredText(args.issue, "issue")
        const comment = await access.client.createComment(
          { issueId, body: requiredText(args.body, "body") },
          run.signal,
        )
        const issue = shown?.issue
        return {
          text: `Added a comment to ${issue === undefined ? issueId : issueHeadline(issue)}`,
          data: {
            comment: commentData(comment),
            ...(issue === undefined ? {} : { issue }),
          },
        }
      },
    }),
  ]
}
