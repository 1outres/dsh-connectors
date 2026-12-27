import type {
  ConnectorJson,
  ConnectorJsonObject,
  ConnectorPreview,
  ConnectorTool,
} from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import type { LinearAccess } from "../access"
import { accessOf } from "../access"
import { mentionFields } from "../model/mentions"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import { priorityText, projectData } from "../model/text"
import { dateOf, optionalDate, priorityOf, requiredText, teamOf, tool, userOf } from "./kit"

const NamedRefSchema = z
  .object({
    id: z.string(),
    name: z.string(),
  })
  .strip()

const TeamSnapshotSchema = z
  .object({
    id: z.string(),
    key: z.string(),
    name: z.string(),
    visibility: z.string(),
    archivedAt: z.string().nullable(),
  })
  .strip()

const ProjectTeamSchema = z
  .object({
    id: z.string(),
    key: z.string(),
    name: z.string(),
    visibility: z.string(),
  })
  .strip()

const ProjectSnapshotSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slugId: z.string(),
    description: z.string(),
    status: z
      .object({
        id: z.string(),
        name: z.string(),
        type: z.string(),
      })
      .strip(),
    lead: NamedRefSchema.nullable(),
    startDate: z.string().nullable(),
    targetDate: z.string().nullable(),
    priority: z.number(),
    priorityLabel: z.string(),
    progress: z.number(),
    url: z.string(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
    teams: z.array(ProjectTeamSchema),
  })
  .strip()

const CreateProjectSnapshotSchema = z
  .object({
    teams: z.array(TeamSnapshotSchema),
    lead: NamedRefSchema.nullable(),
    priority: z.number(),
    startDate: z.string().nullable(),
    targetDate: z.string().nullable(),
  })
  .strip()

const ChangeSchema = z
  .object({
    label: z.string(),
    now: z.string(),
    next: z.string(),
  })
  .strip()

const UpdateProjectSnapshotSchema = z
  .object({
    project: ProjectSnapshotSchema,
    changes: z.array(ChangeSchema),
  })
  .strip()

const DeleteProjectSnapshotSchema = z
  .object({
    project: ProjectSnapshotSchema,
  })
  .strip()

const teamNames = (teams: readonly { readonly name: string }[]): string =>
  teams.length === 0 ? "none" : teams.map((team) => oneLine(team.name)).join(", ")

const teamKey = (teams: readonly { readonly id: string; readonly visibility: string }[]): string =>
  teams
    .map((team) => `${team.id}:${team.visibility}`)
    .sort()
    .join(",")

async function teamsOf(access: LinearAccess, values: readonly string[], signal: AbortSignal) {
  const unique = [...new Set(values)]
  if (unique.length === 0) throw new Error("give at least one team")
  const teams = []
  for (const value of unique) teams.push(await teamOf(access, value, signal))
  return teams
}

function createProjectPreview(
  args: {
    readonly name: string
    readonly description?: string
    readonly content?: string
  },
  snapshot: ConnectorJson | undefined,
): ConnectorPreview {
  const shown = snapshotOf(CreateProjectSnapshotSchema, snapshot)
  return {
    title: "Create a Linear project?",
    fields: [
      { label: "Name", value: oneLine(args.name) },
      {
        label: "Teams",
        value: shown.teams.map((team) => `${oneLine(team.name)} (${team.visibility})`).join(", "),
      },
      { label: "Lead", value: shown.lead === null ? "nobody" : oneLine(shown.lead.name) },
      { label: "Priority", value: priorityText(shown.priority) },
      { label: "Start", value: shown.startDate ?? "none" },
      { label: "Target", value: shown.targetDate ?? "none" },
      ...(args.description === undefined
        ? []
        : [{ label: "Description", value: oneLine(args.description) }]),
      ...mentionFields(
        [args.description, args.content].filter((entry) => entry !== undefined).join("\n"),
      ),
      { label: "Notifies", value: "Linear may notify project members and subscribers." },
    ],
    ...(args.content === undefined ? {} : { body: args.content }),
  }
}

function updateProjectPreview(
  args: {
    readonly description?: string
    readonly content?: string
  },
  snapshot: ConnectorJson | undefined,
): ConnectorPreview {
  const shown = snapshotOf(UpdateProjectSnapshotSchema, snapshot)
  return {
    title: "Change this Linear project?",
    fields: [
      { label: "Project", value: oneLine(shown.project.name) },
      ...shown.changes.map((change) => ({
        label: change.label,
        value: `${change.now} → ${change.next}`,
      })),
      ...mentionFields(
        [args.description, args.content].filter((entry) => entry !== undefined).join("\n"),
      ),
      { label: "Notifies", value: "Linear may notify project members and subscribers." },
    ],
    ...(args.content === undefined ? {} : { body: args.content }),
  }
}

function deleteProjectPreview(snapshot: ConnectorJson | undefined): ConnectorPreview {
  const shown = snapshotOf(DeleteProjectSnapshotSchema, snapshot)
  return {
    title: "Move this Linear project to the trash?",
    fields: [
      { label: "Project", value: oneLine(shown.project.name) },
      { label: "Status", value: oneLine(shown.project.status.name) },
      {
        label: "Lead",
        value: shown.project.lead === null ? "nobody" : oneLine(shown.project.lead.name),
      },
      { label: "Teams", value: teamNames(shown.project.teams) },
      { label: "Updated", value: shown.project.updatedAt },
      {
        label: "Effect",
        value:
          "The project moves to the trash. Linear keeps it for 30 days, and you can restore it in Linear.",
      },
    ],
  }
}

function sameTeams(
  left: readonly { readonly id: string; readonly visibility: string }[],
  right: readonly { readonly id: string; readonly visibility: string }[],
): boolean {
  return teamKey(left) === teamKey(right)
}

export function projectTools(): ConnectorTool<LinearAccess, undefined>[] {
  return [
    tool({
      name: "create_project",
      description: `Create a Linear project in one or more teams. Asks the user first.`,
      parameters: {
        name: { type: "string", required: true, description: "The project's name." },
        teams: {
          type: "array",
          items: { type: "string" },
          required: true,
          description: "Team ids or keys. Give at least one.",
        },
        description: { type: "string", description: "A short description of the project." },
        content: { type: "string", description: "The project's overview in Markdown." },
        lead: { type: "string", description: "A user UUID, or me for this account." },
        priority: {
          type: "string",
          enum: ["none", "urgent", "high", "medium", "low"],
          description: "The project's priority.",
        },
        start_date: { type: "string", description: "The start date, like 2026-12-31." },
        target_date: { type: "string", description: "The target date, like 2026-12-31." },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        requiredText(args.name, "name")
        const access = accessOf(run)
        const teams = await teamsOf(access, args.teams, run.signal)
        const lead =
          args.lead === undefined
            ? null
            : await userOf(access, args.lead, access.viewerId, run.signal, "the project lead")
        return {
          teams: teams.map((team) => ({
            id: team.id,
            key: team.key,
            name: team.name,
            visibility: team.visibility,
            archivedAt: team.archivedAt,
          })),
          lead: lead === null ? null : { id: lead.id, name: lead.name },
          priority: priorityOf(args.priority) ?? 0,
          startDate: args.start_date === undefined ? null : dateOf(args.start_date, "start_date"),
          targetDate:
            args.target_date === undefined ? null : dateOf(args.target_date, "target_date"),
        }
      },
      preview: createProjectPreview,
      async recheck(_args, run) {
        const shown = shownSnapshot(CreateProjectSnapshotSchema, run)
        const access = accessOf(run)
        for (const team of shown.teams) {
          const now = await access.client.findTeam(team.id, run.signal)
          if (now.archivedAt !== null) {
            return {
              proceed: false,
              reason: `the team ${now.name} was archived since it was shown for approval`,
            }
          }
          if (now.visibility !== team.visibility) {
            return {
              proceed: false,
              reason:
                "who can see a team changed since the project was shown for approval; who can see the project changed",
            }
          }
        }
        if (shown.lead !== null) {
          const lead = await access.client.user(shown.lead.id, run.signal)
          if (!lead.active || !lead.isAssignable) {
            return {
              proceed: false,
              reason:
                "the project lead can no longer be assigned since the project was shown for approval",
            }
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const teams = await teamsOf(access, args.teams, run.signal)
        const lead =
          args.lead === undefined
            ? undefined
            : (await userOf(access, args.lead, access.viewerId, run.signal, "the project lead")).id
        const input: ConnectorJsonObject = {
          name: requiredText(args.name, "name"),
          teamIds: teams.map((team) => team.id),
          ...(args.description === undefined ? {} : { description: args.description }),
          ...(args.content === undefined ? {} : { content: args.content }),
          ...(lead === undefined ? {} : { leadId: lead }),
          ...(args.priority === undefined ? {} : { priority: priorityOf(args.priority) ?? 0 }),
          ...(args.start_date === undefined
            ? {}
            : { startDate: dateOf(args.start_date, "start_date") }),
          ...(args.target_date === undefined
            ? {}
            : { targetDate: dateOf(args.target_date, "target_date") }),
        }
        const project = await access.client.projectCreate(input, run.signal)
        return {
          text: `Created project ${oneLine(project.name)}`,
          data: { project: projectData(project) },
        }
      },
    }),
    tool({
      name: "update_project",
      description: `Change a Linear project's name, description, overview, lead, priority, start date, target date or teams. Asks the user first.`,
      parameters: {
        project: {
          type: "string",
          required: true,
          description: "The project UUID, slug or identifier.",
        },
        name: { type: "string", description: "The new name." },
        description: { type: "string", description: "The new short description." },
        content: {
          type: "string",
          description:
            "The new Markdown overview. An empty overview cannot be set by Linear; give new text.",
        },
        lead: {
          oneOf: [{ type: "string" }, { type: "null" }],
          description: "A user UUID, me, or null to remove the lead.",
        },
        priority: {
          type: "string",
          enum: ["none", "urgent", "high", "medium", "low"],
          description: "The new priority.",
        },
        start_date: {
          oneOf: [{ type: "string" }, { type: "null" }],
          description: "The start date, or null to remove it.",
        },
        target_date: {
          oneOf: [{ type: "string" }, { type: "null" }],
          description: "The target date, or null to remove it.",
        },
        teams: {
          type: "array",
          items: { type: "string" },
          description: "The full list of team ids or keys. Give at least one.",
        },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        const hasChange =
          args.name !== undefined ||
          args.description !== undefined ||
          args.content !== undefined ||
          args.lead !== undefined ||
          args.priority !== undefined ||
          args.start_date !== undefined ||
          args.target_date !== undefined ||
          args.teams !== undefined
        if (!hasChange) throw new Error("give at least one field to change")
        const access = accessOf(run)
        const project = await access.client.project(
          requiredText(args.project, "project"),
          run.signal,
        )
        const changes: { label: string; now: string; next: string }[] = []
        if (args.name !== undefined) {
          const name = requiredText(args.name, "name")
          changes.push({ label: "Name", now: oneLine(project.name), next: oneLine(name) })
        }
        if (args.description !== undefined) {
          changes.push({
            label: "Description",
            now: oneLine(project.description),
            next: oneLine(args.description),
          })
        }
        if (args.content !== undefined) {
          if (args.content.trim() === "") {
            throw new Error(
              "content must not be blank; Linear does not clear a project overview with an empty string",
            )
          }
          changes.push({ label: "Overview", now: "current", next: "replaced" })
        }
        if (args.lead !== undefined) {
          const next =
            args.lead === null
              ? "nobody"
              : oneLine(
                  (await userOf(access, args.lead, access.viewerId, run.signal, "the project lead"))
                    .name,
                )
          changes.push({
            label: "Lead",
            now: project.lead === null ? "nobody" : oneLine(project.lead.name),
            next,
          })
        }
        if (args.priority !== undefined) {
          changes.push({
            label: "Priority",
            now: oneLine(project.priorityLabel),
            next: priorityText(priorityOf(args.priority) ?? 0),
          })
        }
        if (args.start_date !== undefined) {
          const next = optionalDate(args.start_date, "start_date") ?? null
          changes.push({
            label: "Start",
            now: project.startDate ?? "none",
            next: next ?? "none",
          })
        }
        if (args.target_date !== undefined) {
          const next = optionalDate(args.target_date, "target_date") ?? null
          changes.push({
            label: "Target",
            now: project.targetDate ?? "none",
            next: next ?? "none",
          })
        }
        if (args.teams !== undefined) {
          const teams = await teamsOf(access, args.teams, run.signal)
          changes.push({
            label: "Teams",
            now: teamNames(project.teams.nodes),
            next: teamNames(teams),
          })
        }
        return { project: projectData(project), changes }
      },
      preview: updateProjectPreview,
      async recheck(_args, run) {
        const shown = shownSnapshot(UpdateProjectSnapshotSchema, run)
        const project = await accessOf(run).client.project(shown.project.id, run.signal)
        if (project.updatedAt !== shown.project.updatedAt) {
          return {
            proceed: false,
            reason: `the project changed since it was shown for approval (updated ${shown.project.updatedAt}, now ${project.updatedAt}); read it again`,
          }
        }
        if (
          project.archivedAt !== shown.project.archivedAt ||
          (project.trashed ?? false) !== shown.project.trashed ||
          !sameTeams(project.teams.nodes, shown.project.teams)
        ) {
          return {
            proceed: false,
            reason:
              "the project's teams or archive state changed since it was shown for approval; who can see the project changed",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const teams =
          args.teams === undefined ? undefined : await teamsOf(access, args.teams, run.signal)
        const lead =
          args.lead === undefined
            ? undefined
            : args.lead === null
              ? null
              : (await userOf(access, args.lead, access.viewerId, run.signal, "the project lead"))
                  .id
        const input: ConnectorJsonObject = {
          ...(args.name === undefined ? {} : { name: requiredText(args.name, "name") }),
          ...(args.description === undefined ? {} : { description: args.description }),
          ...(args.content === undefined
            ? {}
            : (() => {
                if (args.content.trim() === "") {
                  throw new Error(
                    "content must not be blank; Linear does not clear a project overview with an empty string",
                  )
                }
                return { content: args.content }
              })()),
          ...(lead === undefined ? {} : { leadId: lead }),
          ...(args.priority === undefined ? {} : { priority: priorityOf(args.priority) ?? 0 }),
          ...(args.start_date === undefined
            ? {}
            : { startDate: optionalDate(args.start_date, "start_date") ?? null }),
          ...(args.target_date === undefined
            ? {}
            : { targetDate: optionalDate(args.target_date, "target_date") ?? null }),
          ...(teams === undefined ? {} : { teamIds: teams.map((team) => team.id) }),
        }
        if (Object.keys(input).length === 0) {
          throw new Error("give at least one field to change")
        }
        const shown = approvedSnapshot(UpdateProjectSnapshotSchema, run)
        const projectId =
          shown?.project.id ??
          (await access.client.project(requiredText(args.project, "project"), run.signal)).id
        const project = await access.client.projectUpdate(projectId, input, run.signal)
        return {
          text: `Changed project ${oneLine(project.name)}`,
          data: { project: projectData(project) },
        }
      },
    }),
    tool({
      name: "delete_project",
      description: `Move a Linear project to the trash. Asks the user first. Linear keeps it for 30 days.`,
      parameters: {
        project: {
          type: "string",
          required: true,
          description: "The project UUID, slug or identifier.",
        },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        const project = await accessOf(run).client.project(
          requiredText(args.project, "project"),
          run.signal,
        )
        return { project: projectData(project) }
      },
      preview: (_args, snapshot) => deleteProjectPreview(snapshot),
      async recheck(_args, run) {
        const shown = shownSnapshot(DeleteProjectSnapshotSchema, run)
        const project = await accessOf(run).client.project(shown.project.id, run.signal)
        if (project.updatedAt !== shown.project.updatedAt) {
          return {
            proceed: false,
            reason: `the project changed since it was shown for approval (updated ${shown.project.updatedAt}, now ${project.updatedAt}); read it again`,
          }
        }
        if (
          project.archivedAt !== shown.project.archivedAt ||
          (project.trashed ?? false) !== shown.project.trashed ||
          !sameTeams(project.teams.nodes, shown.project.teams)
        ) {
          return {
            proceed: false,
            reason:
              "the project's teams or archive state changed since it was shown for approval; who can see the project changed",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const shown = approvedSnapshot(DeleteProjectSnapshotSchema, run)
        const projectId =
          shown?.project.id ??
          (await access.client.project(requiredText(args.project, "project"), run.signal)).id
        const project = await access.client.deleteProject(projectId, run.signal)
        return {
          text: `Moved project ${oneLine(project.name)} to the trash`,
          data: { project: projectData(project) },
        }
      },
    }),
  ]
}
