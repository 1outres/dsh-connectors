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
import { IssueRefSchema, TeamRefSchema, UserRefSchema } from "../linear/answers"
import { mentionFields } from "../model/mentions"
import { approvedSnapshot, shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  documentAudience,
  documentData,
  documentLocation,
  issueAudience,
  projectAudience,
  teamAudience,
} from "../model/text"
import { given, requiredText, teamOf, tool } from "./kit"

const DocumentTeamSchema = TeamRefSchema

const DocumentProjectSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slugId: z.string(),
    teams: z.array(DocumentTeamSchema),
  })
  .strip()

const DocumentSnapshotSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    url: z.string(),
    slugId: z.string(),
    team: DocumentTeamSchema.nullable(),
    project: DocumentProjectSchema.nullable(),
    issue: IssueRefSchema.nullable(),
    parentDocument: z
      .object({
        id: z.string(),
        title: z.string(),
      })
      .strip()
      .nullable(),
    personalUser: UserRefSchema.nullable(),
    isWorkspaceLevel: z.boolean(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
    place: z.string(),
    audience: z.string(),
  })
  .strip()

const TeamLocationSchema = z
  .object({
    id: z.string(),
    key: z.string(),
    name: z.string(),
    visibility: z.string(),
    archivedAt: z.string().nullable(),
  })
  .strip()

const ProjectLocationSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slugId: z.string(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean(),
    updatedAt: z.string(),
    teams: z.array(DocumentTeamSchema),
  })
  .strip()

const IssueLocationSchema = z
  .object({
    id: z.string(),
    identifier: z.string(),
    title: z.string(),
    team: DocumentTeamSchema.nullable(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean(),
    updatedAt: z.string(),
  })
  .strip()

const CreateDocumentSnapshotSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("team"),
      team: TeamLocationSchema,
      place: z.string(),
      audience: z.string(),
    })
    .strip(),
  z
    .object({
      kind: z.literal("project"),
      project: ProjectLocationSchema,
      place: z.string(),
      audience: z.string(),
    })
    .strip(),
  z
    .object({
      kind: z.literal("issue"),
      issue: IssueLocationSchema,
      place: z.string(),
      audience: z.string(),
    })
    .strip(),
  z
    .object({
      kind: z.literal("parent"),
      document: DocumentSnapshotSchema,
      place: z.string(),
      audience: z.string(),
    })
    .strip(),
  z
    .object({
      kind: z.literal("personal"),
      userId: z.string(),
      place: z.string(),
      audience: z.string(),
    })
    .strip(),
])

const ChangeSchema = z
  .object({
    label: z.string(),
    now: z.string(),
    next: z.string(),
  })
  .strip()

const UpdateDocumentSnapshotSchema = z
  .object({
    document: DocumentSnapshotSchema,
    changes: z.array(ChangeSchema),
  })
  .strip()

const DeleteDocumentSnapshotSchema = z
  .object({
    document: DocumentSnapshotSchema,
  })
  .strip()

type DocumentPlace =
  | { readonly kind: "team" | "project" | "issue" | "parent"; readonly value: string }
  | { readonly kind: "personal"; readonly value: "" }

type CreateDocumentSnapshot = z.infer<typeof CreateDocumentSnapshotSchema>

interface DocumentPlaceArguments {
  readonly team?: string
  readonly project?: string
  readonly issue?: string
  readonly parent_document?: string
  readonly personal?: boolean
}

function placeOf(args: DocumentPlaceArguments): DocumentPlace {
  const places: DocumentPlace[] = []
  const team = given(args.team)
  const project = given(args.project)
  const issue = given(args.issue)
  const parent = given(args.parent_document)
  if (team !== undefined) places.push({ kind: "team", value: team })
  if (project !== undefined) places.push({ kind: "project", value: project })
  if (issue !== undefined) places.push({ kind: "issue", value: issue })
  if (parent !== undefined) places.push({ kind: "parent", value: parent })
  if (args.personal === true) places.push({ kind: "personal", value: "" })
  if (places.length !== 1) {
    throw new Error("give exactly one of team, project, issue, parent_document or personal")
  }
  return places[0] as DocumentPlace
}

const documentSnapshotOf = (document: Parameters<typeof documentData>[0]) => ({
  ...documentData(document),
  place: documentLocation(document),
  audience: documentAudience(document),
})

const projectPlace = (project: {
  readonly name: string
  readonly teams: {
    readonly nodes: readonly { readonly name: string; readonly visibility: string }[]
  }
}): string =>
  `project ${oneLine(project.name)} (teams: ${project.teams.nodes
    .map((team) => `${oneLine(team.name)} ${team.visibility}`)
    .join(", ")})`

const issuePlace = (issue: {
  readonly identifier: string
  readonly team: { readonly name: string; readonly visibility: string } | null
}): string =>
  `issue ${issue.identifier} (team ${issue.team === null ? "unknown" : `${oneLine(issue.team.name)} ${issue.team.visibility}`})`

function createDocumentPreview(
  args: { readonly title: string; readonly content?: string },
  snapshot: ConnectorJson | undefined,
): ConnectorPreview {
  const shown = snapshotOf(CreateDocumentSnapshotSchema, snapshot)
  return {
    title: "Create a Linear document?",
    fields: [
      { label: "Title", value: oneLine(args.title) },
      { label: "Place", value: shown.place },
      ...mentionFields(args.content),
      {
        label: "Visible to",
        value: shown.kind === "personal" ? "only you" : "the people who can see the place above",
      },
    ],
    ...(args.content === undefined ? {} : { body: args.content }),
  }
}

function updateDocumentPreview(
  args: { readonly content?: string },
  snapshot: ConnectorJson | undefined,
): ConnectorPreview {
  const shown = snapshotOf(UpdateDocumentSnapshotSchema, snapshot)
  return {
    title: "Change this Linear document?",
    fields: [
      { label: "Document", value: oneLine(shown.document.title) },
      { label: "Place", value: shown.document.place },
      ...shown.changes.map((change) => ({
        label: change.label,
        value: `${change.now} → ${change.next}`,
      })),
      ...mentionFields(args.content),
    ],
    ...(args.content === undefined ? {} : { body: args.content }),
  }
}

function deleteDocumentPreview(snapshot: ConnectorJson | undefined): ConnectorPreview {
  const shown = snapshotOf(DeleteDocumentSnapshotSchema, snapshot)
  return {
    title: "Move this Linear document to the trash?",
    fields: [
      { label: "Document", value: oneLine(shown.document.title) },
      { label: "Place", value: shown.document.place },
      { label: "Updated", value: shown.document.updatedAt },
      {
        label: "Effect",
        value:
          "The document and its sub-documents move to the trash. Linear keeps them for 30 days, and you can restore them in Linear.",
      },
    ],
  }
}

function hasUpdate(args: { readonly title?: string; readonly content?: string }): boolean {
  return args.title !== undefined || args.content !== undefined
}

export function documentTools(): ConnectorTool<LinearAccess, undefined>[] {
  return [
    tool({
      name: "create_document",
      description: `Create a Linear document in a team, project, issue, under a parent document or as a personal document. Asks the user first. Give exactly one place.`,
      parameters: {
        title: { type: "string", required: true, description: "The document's title." },
        content: { type: "string", description: "The document's body in Markdown." },
        team: { type: "string", description: "Place it in this team, by id or key." },
        project: {
          type: "string",
          description: "Place it in this project, by UUID, slug or identifier.",
        },
        issue: { type: "string", description: "Place it in this issue, by UUID or identifier." },
        parent_document: {
          type: "string",
          description: "Make it a page under this document, by UUID or slug.",
        },
        personal: { type: "boolean", description: "Make it a personal document of this account." },
      },
      permission: { default: "ask" },
      async snapshot(args, run): Promise<CreateDocumentSnapshot> {
        requiredText(args.title, "title")
        const access = accessOf(run)
        const place = placeOf(args)
        switch (place.kind) {
          case "team": {
            const team = await teamOf(access, place.value, run.signal)
            return {
              kind: "team",
              team: {
                id: team.id,
                key: team.key,
                name: team.name,
                visibility: team.visibility,
                archivedAt: team.archivedAt,
              },
              place: `team ${oneLine(team.name)} (${team.visibility})`,
              audience: teamAudience(team),
            }
          }
          case "project": {
            const project = await access.client.project(place.value, run.signal)
            if (project.archivedAt !== null || project.trashed === true) {
              throw new Error(`the project ${project.name} is archived or in the trash`)
            }
            return {
              kind: "project",
              project: {
                id: project.id,
                name: project.name,
                slugId: project.slugId,
                archivedAt: project.archivedAt,
                trashed: project.trashed ?? false,
                updatedAt: project.updatedAt,
                teams: project.teams.nodes.map((team) => ({
                  id: team.id,
                  key: team.key,
                  name: team.name,
                  visibility: team.visibility,
                })),
              },
              place: projectPlace(project),
              audience: projectAudience(project),
            }
          }
          case "issue": {
            const issue = await access.client.issue(place.value, run.signal)
            if (issue.archivedAt !== null || issue.trashed === true) {
              throw new Error(`the issue ${issue.identifier} is archived or in the trash`)
            }
            return {
              kind: "issue",
              issue: {
                id: issue.id,
                identifier: issue.identifier,
                title: issue.title,
                team: issue.team,
                archivedAt: issue.archivedAt,
                trashed: issue.trashed ?? false,
                updatedAt: issue.updatedAt,
              },
              place: issuePlace(issue),
              audience: issueAudience(issue),
            }
          }
          case "parent": {
            const document = await access.client.document(place.value, run.signal)
            if (document.archivedAt !== null || document.trashed === true) {
              throw new Error(`the document ${document.title} is archived or in the trash`)
            }
            const snapshot = documentSnapshotOf(document)
            return {
              kind: "parent",
              document: snapshot,
              place: `under ${oneLine(document.title)} (${snapshot.place})`,
              audience: snapshot.audience,
            }
          }
          case "personal":
            return {
              kind: "personal",
              userId: access.viewerId,
              place: "personal (only you)",
              audience: `personal:${access.viewerId}`,
            }
        }
      },
      preview: createDocumentPreview,
      async recheck(_args, run) {
        const shown = shownSnapshot(CreateDocumentSnapshotSchema, run)
        const access = accessOf(run)
        switch (shown.kind) {
          case "team": {
            const team = await access.client.findTeam(shown.team.id, run.signal)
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
                    "who can see the team changed since it was shown for approval; who can see the document changed",
                }
          }
          case "project": {
            const project = await access.client.project(shown.project.id, run.signal)
            if (
              project.updatedAt !== shown.project.updatedAt ||
              project.archivedAt !== shown.project.archivedAt ||
              (project.trashed ?? false) !== shown.project.trashed ||
              projectAudience(project) !== shown.audience
            ) {
              return {
                proceed: false,
                reason:
                  "the project changed since it was shown for approval; who can see the document changed",
              }
            }
            return { proceed: true }
          }
          case "issue": {
            const issue = await access.client.issue(shown.issue.id, run.signal)
            if (
              issue.updatedAt !== shown.issue.updatedAt ||
              issue.archivedAt !== shown.issue.archivedAt ||
              (issue.trashed ?? false) !== shown.issue.trashed ||
              issueAudience(issue) !== shown.audience
            ) {
              return {
                proceed: false,
                reason:
                  "the issue changed since it was shown for approval; who can see the document changed",
              }
            }
            return { proceed: true }
          }
          case "parent": {
            const document = await access.client.document(shown.document.id, run.signal)
            if (
              document.updatedAt !== shown.document.updatedAt ||
              document.archivedAt !== shown.document.archivedAt ||
              (document.trashed ?? false) !== shown.document.trashed ||
              documentAudience(document) !== shown.audience
            ) {
              return {
                proceed: false,
                reason:
                  "the parent document changed since it was shown for approval; who can see the document changed",
              }
            }
            return { proceed: true }
          }
          case "personal":
            return { proceed: true }
        }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const place = placeOf(args)
        const container: Record<string, ConnectorJson> = {}
        switch (place.kind) {
          case "team":
            container.teamId = (await teamOf(access, place.value, run.signal)).id
            break
          case "project":
            container.projectId = (await access.client.project(place.value, run.signal)).id
            break
          case "issue":
            container.issueId = (await access.client.issue(place.value, run.signal)).id
            break
          case "parent":
            container.parentDocumentId = (await access.client.document(place.value, run.signal)).id
            break
          case "personal":
            container.personalUserId = access.viewerId
            break
        }
        const input: ConnectorJsonObject = {
          title: requiredText(args.title, "title"),
          ...(args.content === undefined ? {} : { content: args.content }),
          ...container,
        }
        const document = await access.client.documentCreate(input, run.signal)
        return {
          text: `Created document ${oneLine(document.title)}`,
          data: { document: documentData(document) },
        }
      },
    }),
    tool({
      name: "update_document",
      description: `Change a Linear document's title or Markdown body. Asks the user first.`,
      parameters: {
        document: {
          type: "string",
          required: true,
          description: "The document UUID or slug.",
        },
        title: { type: "string", description: "The new title." },
        content: {
          type: "string",
          description:
            "The new Markdown body. An empty body cannot be set by Linear; give new text.",
        },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        if (!hasUpdate(args)) throw new Error("give a title or content to change")
        const document = await accessOf(run).client.document(
          requiredText(args.document, "document"),
          run.signal,
        )
        const changes: { label: string; now: string; next: string }[] = []
        if (args.title !== undefined) {
          const title = requiredText(args.title, "title")
          changes.push({
            label: "Title",
            now: oneLine(document.title),
            next: oneLine(title),
          })
        }
        if (args.content !== undefined) {
          if (args.content.trim() === "") {
            throw new Error(
              "content must not be blank; Linear does not clear a document body with an empty string",
            )
          }
          changes.push({ label: "Body", now: "current", next: "replaced" })
        }
        return { document: documentSnapshotOf(document), changes }
      },
      preview: updateDocumentPreview,
      async recheck(_args, run) {
        const shown = shownSnapshot(UpdateDocumentSnapshotSchema, run)
        const document = await accessOf(run).client.document(shown.document.id, run.signal)
        if (
          document.updatedAt !== shown.document.updatedAt ||
          document.archivedAt !== shown.document.archivedAt ||
          (document.trashed ?? false) !== shown.document.trashed ||
          documentAudience(document) !== shown.document.audience
        ) {
          return {
            proceed: false,
            reason:
              "the document changed since it was shown for approval; who can see it changed or someone edited it",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        if (!hasUpdate(args)) throw new Error("give a title or content to change")
        const access = accessOf(run)
        const input: ConnectorJsonObject = {
          ...(args.title === undefined ? {} : { title: requiredText(args.title, "title") }),
          ...(args.content === undefined
            ? {}
            : (() => {
                if (args.content.trim() === "") {
                  throw new Error(
                    "content must not be blank; Linear does not clear a document body with an empty string",
                  )
                }
                return { content: args.content }
              })()),
        }
        const shown = approvedSnapshot(UpdateDocumentSnapshotSchema, run)
        const id =
          shown?.document.id ??
          (await access.client.document(requiredText(args.document, "document"), run.signal)).id
        const document = await access.client.documentUpdate(id, input, run.signal)
        return {
          text: `Changed document ${oneLine(document.title)}`,
          data: { document: documentData(document) },
        }
      },
    }),
    tool({
      name: "delete_document",
      description: `Move a Linear document and its sub-documents to the trash. Asks the user first. Linear keeps them for 30 days.`,
      parameters: {
        document: {
          type: "string",
          required: true,
          description: "The document UUID or slug.",
        },
      },
      permission: { default: "ask" },
      async snapshot(args, run) {
        const document = await accessOf(run).client.document(
          requiredText(args.document, "document"),
          run.signal,
        )
        return { document: documentSnapshotOf(document) }
      },
      preview: (_args, snapshot) => deleteDocumentPreview(snapshot),
      async recheck(_args, run) {
        const shown = shownSnapshot(DeleteDocumentSnapshotSchema, run)
        const document = await accessOf(run).client.document(shown.document.id, run.signal)
        if (
          document.updatedAt !== shown.document.updatedAt ||
          document.archivedAt !== shown.document.archivedAt ||
          (document.trashed ?? false) !== shown.document.trashed ||
          documentAudience(document) !== shown.document.audience
        ) {
          return {
            proceed: false,
            reason:
              "the document changed since it was shown for approval; who can see it changed or someone edited it",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const shown = approvedSnapshot(DeleteDocumentSnapshotSchema, run)
        const id =
          shown?.document.id ??
          (await access.client.document(requiredText(args.document, "document"), run.signal)).id
        const document = await access.client.deleteDocument(id, run.signal)
        return {
          text: `Moved document ${oneLine(document.title)} to the trash`,
          data: { document: documentData(document) },
        }
      },
    }),
  ]
}
