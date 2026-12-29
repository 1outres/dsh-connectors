import type {
  ConnectorJson,
  ConnectorJsonObject,
  ConnectorPreviewField,
  ConnectorTool,
} from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import type { LinearAccess } from "../access"
import { accessOf } from "../access"
import { IssueFactsSchema, IssueSummarySchema } from "../linear/answers"
import { mentionFields } from "../model/mentions"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import { issueDetailData, issueHeadline, issueSummaryData, priorityText } from "../model/text"
import {
  dateOf,
  estimateOf,
  nullableEstimateOf,
  optionalDate,
  priorityOf,
  requiredText,
  teamIdOf,
  tool,
} from "./kit"

const NamedRefSchema = z
  .object({
    id: z.string(),
    name: z.string(),
  })
  .strip()

const ParentRefSchema = z
  .object({
    id: z.string(),
    identifier: z.string(),
    title: z.string(),
  })
  .strip()

const CreateIssueSnapshotSchema = z
  .object({
    team: z
      .object({
        id: z.string(),
        key: z.string(),
        name: z.string(),
        visibility: z.string(),
        archivedAt: z.string().nullable(),
      })
      .strip(),
    state: NamedRefSchema.nullable(),
    assignee: NamedRefSchema.nullable(),
    labels: z.array(NamedRefSchema),
    project: NamedRefSchema.nullable(),
    cycle: z
      .object({
        id: z.string(),
        name: z.string().nullable(),
        number: z.number(),
      })
      .strip()
      .nullable(),
    parent: ParentRefSchema.nullable(),
    priority: z.number(),
    estimate: z.number().nullable(),
    dueDate: z.string().nullable(),
  })
  .strip()

const ChangeSchema = z
  .object({
    label: z.string(),
    now: z.string(),
    next: z.string(),
  })
  .strip()

const UpdateIssueSnapshotSchema = z
  .object({
    issue: IssueFactsSchema,
    changes: z.array(ChangeSchema),
  })
  .strip()

const SubIssuesSchema = z
  .object({
    count: z.number().int(),
    more: z.boolean(),
  })
  .strip()

const DeleteIssueSnapshotSchema = z
  .object({
    issue: IssueSummarySchema,
    subIssues: SubIssuesSchema,
  })
  .strip()

const labelsText = (labels: readonly { readonly name: string }[]): string =>
  labels.length === 0 ? "none" : labels.map((label) => oneLine(label.name)).join(", ")

const teamText = (team: { readonly name: string; readonly visibility: string }): string =>
  `${oneLine(team.name)} (${team.visibility})`

const subIssuesText = (subIssues: { readonly count: number; readonly more: boolean }): string =>
  subIssues.more ? `at least ${subIssues.count}` : String(subIssues.count)

async function stateOf(access: LinearAccess, id: string, teamId: string, signal: AbortSignal) {
  const state = await access.client.workflowState(id, signal)
  if (state.team.id !== teamId) {
    throw new Error(`the workflow state ${state.name} is not in this team`)
  }
  return state
}

async function userOf(access: LinearAccess, value: string, viewerId: string, signal: AbortSignal) {
  const id = value === "me" ? viewerId : value
  const user = await access.client.user(id, signal)
  if (!user.active || !user.isAssignable) {
    throw new Error(`the user ${user.name} cannot be assigned to an issue`)
  }
  return user
}

async function labelsOf(
  access: LinearAccess,
  ids: readonly string[],
  teamId: string,
  signal: AbortSignal,
) {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return []
  if (unique.length > 100) throw new Error("labels must hold 100 ids or fewer")
  const page = await access.client.labels({ ids: unique, first: unique.length }, signal)
  const found = new Map(page.nodes.map((label) => [label.id, label]))
  const labels = unique.flatMap((id) => {
    const label = found.get(id)
    return label === undefined ? [] : [label]
  })
  if (labels.length !== unique.length) {
    throw new Error("a label was not found")
  }
  for (const label of labels) {
    if (label.team !== null && label.team.id !== teamId) {
      throw new Error(`the label ${label.name} is not in this team`)
    }
  }
  return labels
}

async function projectOf(access: LinearAccess, value: string, teamId: string, signal: AbortSignal) {
  const project = await access.client.project(value, signal)
  if (!project.teams.nodes.some((team) => team.id === teamId)) {
    throw new Error(`the project ${project.name} does not include this team`)
  }
  return project
}

async function cycleOf(access: LinearAccess, value: string, teamId: string, signal: AbortSignal) {
  const cycle = await access.client.cycle(value, signal)
  if (cycle.team.id !== teamId) {
    throw new Error(`the cycle ${cycle.name ?? cycle.number} is not in this team`)
  }
  return cycle
}

function hasUpdate(args: {
  readonly title?: string
  readonly description?: string
  readonly state?: string
  readonly assignee?: string | null
  readonly priority?: string
  readonly labels?: readonly string[]
  readonly estimate?: number | null
  readonly due_date?: string | null
  readonly project?: string | null
  readonly cycle?: string | null
  readonly parent?: string | null
}): boolean {
  return (
    args.title !== undefined ||
    args.description !== undefined ||
    args.state !== undefined ||
    args.assignee !== undefined ||
    args.priority !== undefined ||
    args.labels !== undefined ||
    args.estimate !== undefined ||
    args.due_date !== undefined ||
    args.project !== undefined ||
    args.cycle !== undefined ||
    args.parent !== undefined
  )
}

function createIssuePreview(
  args: {
    readonly title: string
    readonly description?: string
    readonly assignee?: string
  },
  snapshot: ConnectorJson | undefined,
): {
  readonly title: string
  readonly fields: readonly ConnectorPreviewField[]
  readonly body?: string
} {
  const shown = snapshotOf(CreateIssueSnapshotSchema, snapshot)
  return {
    title: "Create a Linear issue?",
    fields: [
      { label: "Title", value: oneLine(args.title) },
      { label: "Team", value: teamText(shown.team) },
      { label: "State", value: shown.state === null ? "team default" : oneLine(shown.state.name) },
      {
        label: "Assignee",
        value: shown.assignee === null ? "nobody" : oneLine(shown.assignee.name),
      },
      { label: "Priority", value: priorityText(shown.priority) },
      { label: "Labels", value: labelsText(shown.labels) },
      {
        label: "Estimate",
        value: shown.estimate === null ? "none" : String(shown.estimate),
      },
      { label: "Due date", value: shown.dueDate ?? "none" },
      { label: "Project", value: shown.project === null ? "none" : oneLine(shown.project.name) },
      {
        label: "Cycle",
        value:
          shown.cycle === null
            ? "none"
            : oneLine(shown.cycle.name ?? `Cycle ${shown.cycle.number}`),
      },
      {
        label: "Parent",
        value:
          shown.parent === null
            ? "none"
            : `${shown.parent.identifier} ${oneLine(shown.parent.title)}`,
      },
      ...mentionFields(args.description),
      { label: "Notifies", value: "Linear may notify team members and subscribers." },
    ],
    ...(args.description === undefined ? {} : { body: args.description }),
  }
}

function updateIssuePreview(
  args: {
    readonly description?: string
  },
  snapshot: ConnectorJson | undefined,
): {
  readonly title: string
  readonly fields: readonly ConnectorPreviewField[]
  readonly body?: string
} {
  const shown = snapshotOf(UpdateIssueSnapshotSchema, snapshot)
  return {
    title: "Change this Linear issue?",
    fields: [
      { label: "Issue", value: issueHeadline(shown.issue) },
      { label: "Team", value: teamText(shown.issue.team) },
      ...shown.changes.map((change) => ({
        label: change.label,
        value: `${change.now} → ${change.next}`,
      })),
      ...(args.description === undefined
        ? []
        : [{ label: "Description", value: "replaced; the new text is below the fields" }]),
      ...mentionFields(args.description),
      { label: "Notifies", value: "Linear may notify subscribers when an issue changes." },
    ],
    ...(args.description === undefined ? {} : { body: args.description }),
  }
}

function deleteIssuePreview(
  action: "archive" | "delete",
  snapshot: ConnectorJson | undefined,
): {
  readonly title: string
  readonly fields: readonly ConnectorPreviewField[]
} {
  const shown = snapshotOf(DeleteIssueSnapshotSchema, snapshot)
  return {
    title: action === "archive" ? "Archive this Linear issue?" : "Delete this Linear issue?",
    fields: [
      { label: "Issue", value: issueHeadline(shown.issue) },
      { label: "Team", value: teamText(shown.issue.team) },
      { label: "Updated", value: shown.issue.updatedAt },
      { label: "Sub-issues", value: subIssuesText(shown.subIssues) },
      {
        label: "Effect",
        value:
          action === "archive"
            ? "The issue and its sub-issues are archived."
            : "The issue and its unarchived sub-issues move to the trash. Linear keeps them for 30 days, and you can restore them in Linear.",
      },
    ],
  }
}

export function issueTools(): ConnectorTool<LinearAccess, undefined>[] {
  return [
    tool({
      name: "create_issue",
      description: `Create a Linear issue. Asks the user first. Linear may notify team members and subscribers.`,
      parameters: {
        team: { type: "string", required: true, description: "The team's id or key." },
        title: { type: "string", required: true, description: "The issue's title." },
        description: {
          type: "string",
          description: "The issue's description in Markdown.",
        },
        state: { type: "string", description: "A workflow state UUID for the team." },
        assignee: { type: "string", description: "A user UUID, or me for this account." },
        priority: {
          type: "string",
          enum: ["none", "urgent", "high", "medium", "low"],
          description: "The issue's priority.",
        },
        labels: {
          type: "array",
          items: { type: "string" },
          description: "Label UUIDs for the team.",
        },
        estimate: { type: "integer", description: "The estimate, 0 to 64 in the team's scale." },
        due_date: { type: "string", description: "The due date, like 2026-12-31." },
        project: { type: "string", description: "The project UUID, slug or identifier." },
        cycle: { type: "string", description: "A cycle UUID for the team." },
        parent: { type: "string", description: "The parent issue UUID or identifier." },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        requiredText(args.title, "title")
        const access = accessOf(run)
        const team = await access.client.findTeam(requiredText(args.team, "team"), run.signal)
        if (team.archivedAt !== null) throw new Error(`the team ${team.name} is archived`)
        const state =
          args.state === undefined ? null : await stateOf(access, args.state, team.id, run.signal)
        const assignee =
          args.assignee === undefined
            ? null
            : await userOf(access, args.assignee, access.viewerId, run.signal)
        const labels =
          args.labels === undefined ? [] : await labelsOf(access, args.labels, team.id, run.signal)
        const project =
          args.project === undefined
            ? null
            : await projectOf(access, args.project, team.id, run.signal)
        const cycle =
          args.cycle === undefined ? null : await cycleOf(access, args.cycle, team.id, run.signal)
        const parent =
          args.parent === undefined ? null : await access.client.issue(args.parent, run.signal)
        return {
          team: {
            id: team.id,
            key: team.key,
            name: team.name,
            visibility: team.visibility,
            archivedAt: team.archivedAt,
          },
          state: state === null ? null : { id: state.id, name: state.name },
          assignee: assignee === null ? null : { id: assignee.id, name: assignee.name },
          labels: labels.map((label) => ({ id: label.id, name: label.name })),
          project: project === null ? null : { id: project.id, name: project.name },
          cycle: cycle === null ? null : { id: cycle.id, name: cycle.name, number: cycle.number },
          parent:
            parent === null
              ? null
              : { id: parent.id, identifier: parent.identifier, title: parent.title },
          priority: priorityOf(args.priority) ?? 0,
          estimate: estimateOf(args.estimate) ?? null,
          dueDate: args.due_date === undefined ? null : dateOf(args.due_date, "due_date"),
        }
      },
      preview: createIssuePreview,
      async recheck(_args, run) {
        const shown = shownSnapshot(CreateIssueSnapshotSchema, run)
        const team = await accessOf(run).client.findTeam(shown.team.id, run.signal)
        if (team.archivedAt !== null) {
          return {
            proceed: false,
            reason: "the team was archived since it was shown for approval",
          }
        }
        return team.visibility === shown.team.visibility
          ? { proceed: true }
          : {
              proceed: false,
              reason:
                "who can see the team changed since it was shown for approval; who can see the issue changed",
            }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const teamId = await teamIdOf(access, requiredText(args.team, "team"), run.signal)
        const stateId =
          args.state === undefined
            ? undefined
            : (await stateOf(access, args.state, teamId, run.signal)).id
        const assigneeId =
          args.assignee === undefined
            ? undefined
            : (await userOf(access, args.assignee, access.viewerId, run.signal)).id
        const labelIds =
          args.labels === undefined
            ? undefined
            : (await labelsOf(access, args.labels, teamId, run.signal)).map((label) => label.id)
        const projectId =
          args.project === undefined
            ? undefined
            : (await projectOf(access, args.project, teamId, run.signal)).id
        const cycleId =
          args.cycle === undefined
            ? undefined
            : (await cycleOf(access, args.cycle, teamId, run.signal)).id
        const parentId =
          args.parent === undefined
            ? undefined
            : (await access.client.issue(args.parent, run.signal)).id
        const input: ConnectorJsonObject = {
          teamId,
          title: requiredText(args.title, "title"),
          ...(args.description === undefined ? {} : { description: args.description }),
          ...(stateId === undefined ? {} : { stateId }),
          ...(assigneeId === undefined ? {} : { assigneeId }),
          ...(args.priority === undefined ? {} : { priority: priorityOf(args.priority) ?? 0 }),
          ...(labelIds === undefined ? {} : { labelIds }),
          ...(args.estimate === undefined ? {} : { estimate: estimateOf(args.estimate) ?? 0 }),
          ...(args.due_date === undefined ? {} : { dueDate: dateOf(args.due_date, "due_date") }),
          ...(projectId === undefined ? {} : { projectId }),
          ...(cycleId === undefined ? {} : { cycleId }),
          ...(parentId === undefined ? {} : { parentId }),
        }
        const issue = await access.client.issueCreate(input, run.signal)
        return {
          text: `Created ${issue.identifier}: ${oneLine(issue.title)}`,
          data: { issue: issueDetailData(issue) },
        }
      },
    }),
    tool({
      name: "update_issue",
      description: `Change a Linear issue's title, description, state, assignee, priority, labels, estimate, due date, project, cycle or parent. Asks the user first.`,
      parameters: {
        issue: { type: "string", required: true, description: "The issue UUID or identifier." },
        title: { type: "string", description: "The new title." },
        description: {
          type: "string",
          description: "The new description in Markdown. An empty string clears it.",
        },
        state: { type: "string", description: "A workflow state UUID for the issue's team." },
        assignee: {
          oneOf: [{ type: "string" }, { type: "null" }],
          description: "A user UUID, me, or null to remove the assignee.",
        },
        priority: {
          type: "string",
          enum: ["none", "urgent", "high", "medium", "low"],
          description: "The new priority. none clears it.",
        },
        labels: {
          type: "array",
          items: { type: "string" },
          description: "The full list of label UUIDs. An empty list removes all labels.",
        },
        estimate: {
          oneOf: [{ type: "integer" }, { type: "null" }],
          description: "The estimate 0 to 64, or null to remove it.",
        },
        due_date: {
          oneOf: [{ type: "string" }, { type: "null" }],
          description: "The due date, like 2026-12-31, or null to remove it.",
        },
        project: {
          oneOf: [{ type: "string" }, { type: "null" }],
          description: "The project UUID, slug or identifier, or null to remove it.",
        },
        cycle: {
          oneOf: [{ type: "string" }, { type: "null" }],
          description: "The cycle UUID, or null to remove it.",
        },
        parent: {
          oneOf: [{ type: "string" }, { type: "null" }],
          description: "The parent issue UUID or identifier, or null to remove it.",
        },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        if (!hasUpdate(args)) throw new Error("give at least one field to change")
        const access = accessOf(run)
        const issue = await access.client.issue(requiredText(args.issue, "issue"), run.signal)
        const changes: { label: string; now: string; next: string }[] = []
        if (args.title !== undefined) {
          const title = requiredText(args.title, "title")
          changes.push({ label: "Title", now: oneLine(issue.title), next: oneLine(title) })
        }
        if (args.state !== undefined) {
          const state = await stateOf(access, args.state, issue.team.id, run.signal)
          changes.push({
            label: "State",
            now: oneLine(issue.state.name),
            next: oneLine(state.name),
          })
        }
        if (args.assignee !== undefined) {
          const next =
            args.assignee === null
              ? "nobody"
              : oneLine((await userOf(access, args.assignee, access.viewerId, run.signal)).name)
          changes.push({
            label: "Assignee",
            now: issue.assignee === null ? "nobody" : oneLine(issue.assignee.name),
            next,
          })
        }
        if (args.priority !== undefined) {
          const priority = priorityOf(args.priority) ?? 0
          changes.push({
            label: "Priority",
            now: oneLine(issue.priorityLabel),
            next: priorityText(priority),
          })
        }
        if (args.labels !== undefined) {
          const labels = await labelsOf(access, args.labels, issue.team.id, run.signal)
          changes.push({
            label: "Labels",
            now: labelsText(issue.labels.nodes),
            next: labelsText(labels),
          })
        }
        if (args.estimate !== undefined) {
          const estimate = nullableEstimateOf(args.estimate) ?? null
          changes.push({
            label: "Estimate",
            now: issue.estimate === null ? "none" : String(issue.estimate),
            next: estimate === null ? "none" : String(estimate),
          })
        }
        if (args.due_date !== undefined) {
          const next = optionalDate(args.due_date, "due_date") ?? null
          changes.push({
            label: "Due date",
            now: issue.dueDate ?? "none",
            next: next ?? "none",
          })
        }
        if (args.project !== undefined) {
          const next =
            args.project === null
              ? "none"
              : oneLine((await projectOf(access, args.project, issue.team.id, run.signal)).name)
          changes.push({
            label: "Project",
            now: issue.project === null ? "none" : oneLine(issue.project.name),
            next,
          })
        }
        if (args.cycle !== undefined) {
          const now =
            issue.cycle === null
              ? "none"
              : oneLine(issue.cycle.name ?? `Cycle ${issue.cycle.number}`)
          if (args.cycle === null) {
            changes.push({ label: "Cycle", now, next: "none" })
          } else {
            const cycle = await cycleOf(access, args.cycle, issue.team.id, run.signal)
            changes.push({
              label: "Cycle",
              now,
              next: oneLine(cycle.name ?? `Cycle ${cycle.number}`),
            })
          }
        }
        if (args.parent !== undefined) {
          const now =
            issue.parent === null
              ? "none"
              : `${issue.parent.identifier} ${oneLine(issue.parent.title)}`
          if (args.parent === null) {
            changes.push({ label: "Parent", now, next: "none" })
          } else {
            const parent = await access.client.issue(args.parent, run.signal)
            changes.push({
              label: "Parent",
              now,
              next: `${parent.identifier} ${oneLine(parent.title)}`,
            })
          }
        }
        return { issue: issueDetailData(issue), changes }
      },
      preview: updateIssuePreview,
      async recheck(_args, run) {
        const shown = shownSnapshot(UpdateIssueSnapshotSchema, run)
        const issue = await accessOf(run).client.issue(shown.issue.id, run.signal)
        if (issue.updatedAt !== shown.issue.updatedAt) {
          return {
            proceed: false,
            reason: `the issue changed since it was shown for approval (updated ${shown.issue.updatedAt}, now ${issue.updatedAt}); read it again`,
          }
        }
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
        if (!hasUpdate(args)) throw new Error("give at least one field to change")
        const access = accessOf(run)
        const issue = await access.client.issue(requiredText(args.issue, "issue"), run.signal)
        const stateId =
          args.state === undefined
            ? undefined
            : (await stateOf(access, args.state, issue.team.id, run.signal)).id
        const assigneeId =
          args.assignee === undefined
            ? undefined
            : args.assignee === null
              ? null
              : (await userOf(access, args.assignee, access.viewerId, run.signal)).id
        const labelIds =
          args.labels === undefined
            ? undefined
            : (await labelsOf(access, args.labels, issue.team.id, run.signal)).map(
                (label) => label.id,
              )
        const projectId =
          args.project === undefined
            ? undefined
            : args.project === null
              ? null
              : (await projectOf(access, args.project, issue.team.id, run.signal)).id
        const cycleId =
          args.cycle === undefined
            ? undefined
            : args.cycle === null
              ? null
              : (await cycleOf(access, args.cycle, issue.team.id, run.signal)).id
        const parentId =
          args.parent === undefined
            ? undefined
            : args.parent === null
              ? null
              : (await access.client.issue(args.parent, run.signal)).id
        const input: ConnectorJsonObject = {
          ...(args.title === undefined ? {} : { title: requiredText(args.title, "title") }),
          ...(args.description === undefined ? {} : { description: args.description }),
          ...(stateId === undefined ? {} : { stateId }),
          ...(assigneeId === undefined ? {} : { assigneeId }),
          ...(args.priority === undefined ? {} : { priority: priorityOf(args.priority) ?? 0 }),
          ...(labelIds === undefined ? {} : { labelIds }),
          ...(args.estimate === undefined
            ? {}
            : { estimate: nullableEstimateOf(args.estimate) ?? null }),
          ...(args.due_date === undefined
            ? {}
            : { dueDate: optionalDate(args.due_date, "due_date") ?? null }),
          ...(projectId === undefined ? {} : { projectId }),
          ...(cycleId === undefined ? {} : { cycleId }),
          ...(parentId === undefined ? {} : { parentId }),
        }
        const updated = await access.client.issueUpdate(issue.id, input, run.signal)
        return {
          text: `Changed ${updated.identifier}: ${oneLine(updated.title)}`,
          data: { issue: issueDetailData(updated) },
        }
      },
    }),
    tool({
      name: "archive_issue",
      description: `Archive a Linear issue and its sub-issues. Asks the user first.`,
      parameters: {
        issue: { type: "string", required: true, description: "The issue UUID or identifier." },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        const issue = await accessOf(run).client.issueWithChildren(
          requiredText(args.issue, "issue"),
          run.signal,
        )
        return {
          issue: issueSummaryData(issue),
          subIssues: {
            count: issue.children.nodes.length,
            more: issue.children.pageInfo.hasNextPage,
          },
        }
      },
      preview: (_args, snapshot) => deleteIssuePreview("archive", snapshot),
      async recheck(_args, run) {
        const shown = shownSnapshot(DeleteIssueSnapshotSchema, run)
        const issue = await accessOf(run).client.issue(shown.issue.id, run.signal)
        if (issue.updatedAt !== shown.issue.updatedAt) {
          return {
            proceed: false,
            reason: `the issue changed since it was shown for approval (updated ${shown.issue.updatedAt}, now ${issue.updatedAt}); read it again`,
          }
        }
        if (issue.archivedAt !== null || (issue.trashed ?? false)) {
          return {
            proceed: false,
            reason: "the issue is already archived or in the trash",
          }
        }
        if (
          issue.team.id !== shown.issue.team.id ||
          issue.team.visibility !== shown.issue.team.visibility
        ) {
          return {
            proceed: false,
            reason: "who can see the issue changed since it was shown for approval",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const issue = await accessOf(run).client.archiveIssue(
          requiredText(args.issue, "issue"),
          run.signal,
        )
        return {
          text: `Archived ${issue.identifier}: ${oneLine(issue.title)}`,
          data: { issue: issueSummaryData(issue) },
        }
      },
    }),
    tool({
      name: "delete_issue",
      description: `Move a Linear issue and its unarchived sub-issues to the trash. Asks the user first. Linear keeps them for 30 days.`,
      parameters: {
        issue: { type: "string", required: true, description: "The issue UUID or identifier." },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        const issue = await accessOf(run).client.issueWithChildren(
          requiredText(args.issue, "issue"),
          run.signal,
        )
        return {
          issue: issueSummaryData(issue),
          subIssues: {
            count: issue.children.nodes.length,
            more: issue.children.pageInfo.hasNextPage,
          },
        }
      },
      preview: (_args, snapshot) => deleteIssuePreview("delete", snapshot),
      async recheck(_args, run) {
        const shown = shownSnapshot(DeleteIssueSnapshotSchema, run)
        const issue = await accessOf(run).client.issue(shown.issue.id, run.signal)
        if (issue.updatedAt !== shown.issue.updatedAt) {
          return {
            proceed: false,
            reason: `the issue changed since it was shown for approval (updated ${shown.issue.updatedAt}, now ${issue.updatedAt}); read it again`,
          }
        }
        if ((issue.trashed ?? false) || issue.archivedAt !== null) {
          return {
            proceed: false,
            reason: "the issue is already archived or in the trash",
          }
        }
        if (
          issue.team.id !== shown.issue.team.id ||
          issue.team.visibility !== shown.issue.team.visibility
        ) {
          return {
            proceed: false,
            reason: "who can see the issue changed since it was shown for approval",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const issue = await accessOf(run).client.deleteIssue(
          requiredText(args.issue, "issue"),
          run.signal,
        )
        return {
          text: `Moved ${issue.identifier} to the trash: ${oneLine(issue.title)}`,
          data: { issue: issueSummaryData(issue) },
        }
      },
    }),
  ]
}
