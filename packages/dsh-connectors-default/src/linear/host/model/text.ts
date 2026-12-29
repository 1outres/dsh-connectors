import type { ConnectorJson, ConnectorJsonObject } from "@loutres/dsh-connectors/contract"
import { oneLine, untrusted } from "../../../mail/library"
import type {
  LinearAttachment,
  LinearComment,
  LinearCycle,
  LinearDocument,
  LinearDocumentSummary,
  LinearIssueDetails,
  LinearIssueHistoryEntry,
  LinearIssueRef,
  LinearIssueRelation,
  LinearIssueSummary,
  LinearLabel,
  LinearProject,
  LinearTeam,
  LinearUser,
  LinearWorkflowState,
} from "../linear/answers"

export function priorityText(priority: number): string {
  switch (priority) {
    case 1:
      return "Urgent"
    case 2:
      return "High"
    case 3:
      return "Medium"
    case 4:
      return "Low"
    default:
      return "No priority"
  }
}

const userRef = (user: { readonly id: string; readonly name: string } | null) =>
  user === null ? null : { id: user.id, name: user.name }

const teamRef = (team: {
  readonly id: string
  readonly key: string
  readonly name: string
  readonly visibility: string
}) => ({
  id: team.id,
  key: team.key,
  name: team.name,
  visibility: team.visibility,
})

const issueRefData = (issue: LinearIssueRef) => ({
  id: issue.id,
  identifier: issue.identifier,
  title: issue.title,
  url: issue.url,
  state:
    issue.state === null
      ? null
      : { id: issue.state.id, name: issue.state.name, type: issue.state.type },
  team: issue.team === null ? null : teamRef(issue.team),
})

const projectRef = (project: {
  readonly id: string
  readonly name: string
  readonly slugId: string
}) => ({
  id: project.id,
  name: project.name,
  slugId: project.slugId,
})

const cycleRef = (cycle: {
  readonly id: string
  readonly name: string | null
  readonly number: number
}) => ({
  id: cycle.id,
  name: cycle.name,
  number: cycle.number,
})

export function issueSummaryData(issue: LinearIssueSummary): ConnectorJsonObject {
  return {
    id: issue.id,
    identifier: issue.identifier,
    title: issue.title,
    state: { id: issue.state.id, name: issue.state.name, type: issue.state.type },
    assignee: userRef(issue.assignee),
    priority: issue.priority,
    priorityLabel: issue.priorityLabel,
    updatedAt: issue.updatedAt,
    createdAt: issue.createdAt,
    url: issue.url,
    archivedAt: issue.archivedAt,
    trashed: issue.trashed ?? false,
    team: teamRef(issue.team),
  }
}

export function issueDetailData(issue: LinearIssueDetails): ConnectorJson {
  return {
    ...issueSummaryData(issue),
    estimate: issue.estimate,
    dueDate: issue.dueDate,
    project: issue.project === null ? null : projectRef(issue.project),
    cycle: issue.cycle === null ? null : cycleRef(issue.cycle),
    parent: issue.parent === null ? null : issueRefData(issue.parent),
    labels: issue.labels.nodes.map((label) => ({ id: label.id, name: label.name })),
    creator: userRef(issue.creator),
  }
}

export function issueLine(issue: LinearIssueSummary): string {
  const assignee =
    issue.assignee === null ? "unassigned" : `assigned to ${oneLine(issue.assignee.name)}`
  return `- ${issue.identifier} ${oneLine(issue.title)} · ${oneLine(issue.state.name)} · ${assignee} · ${oneLine(issue.priorityLabel)} · updated ${issue.updatedAt} · ${issue.url}`
}

export function issueHeadline(issue: LinearIssueSummary): string {
  return `${issue.identifier} ${oneLine(issue.title)}`
}

export function commentData(comment: LinearComment): ConnectorJson {
  return {
    id: comment.id,
    body: comment.body,
    url: comment.url,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    parentId: comment.parentId,
    resolvedAt: comment.resolvedAt,
    user: userRef(comment.user),
  }
}

export function commentLine(comment: LinearComment): string {
  const author = comment.user === null ? "someone" : oneLine(comment.user.name)
  const reply = comment.parentId === null ? "" : ` (reply to ${comment.parentId})`
  const resolved = comment.resolvedAt === null ? "" : " (resolved)"
  return `- ${comment.id} by ${author} at ${comment.createdAt}${reply}${resolved}: ${comment.body}`
}

export function relationData(
  relation: LinearIssueRelation,
  direction: "outgoing" | "incoming",
): ConnectorJson {
  const other = direction === "outgoing" ? relation.relatedIssue : relation.issue
  return {
    id: relation.id,
    type: relation.type,
    direction,
    issue: issueRefData(other),
  }
}

const relationLabel = (type: string, direction: "outgoing" | "incoming"): string => {
  if (direction === "outgoing") {
    switch (type) {
      case "blocks":
        return "blocks"
      case "duplicate":
        return "is a duplicate of"
      case "related":
        return "is related to"
      case "similar":
        return "is similar to"
      default:
        return type
    }
  }
  switch (type) {
    case "blocks":
      return "is blocked by"
    case "duplicate":
      return "is duplicated by"
    case "related":
      return "is related to"
    case "similar":
      return "is similar to"
    default:
      return type
  }
}

export function relationLine(
  relation: LinearIssueRelation,
  direction: "outgoing" | "incoming",
): string {
  const other = direction === "outgoing" ? relation.relatedIssue : relation.issue
  const state = other.state === null ? "unknown state" : oneLine(other.state.name)
  return `- ${other.identifier} ${oneLine(other.title)} · ${relationLabel(relation.type, direction)} this issue · ${state} · ${other.url}`
}

const none = (value: string | null | undefined): string =>
  value === null || value === undefined ? "none" : oneLine(value)

const numberText = (value: number | null | undefined): string =>
  value === null || value === undefined ? "none" : String(value)

function historyChange(label: string, from: string, to: string): string | undefined {
  if (from === to) return undefined
  return `${label} ${from} → ${to}`
}

export function historyChanges(entry: LinearIssueHistoryEntry): string[] {
  const changes: string[] = []
  const title = historyChange("title", none(entry.fromTitle), none(entry.toTitle))
  if (title !== undefined) changes.push(title)
  if (entry.updatedDescription === true) changes.push("description changed")
  const state = historyChange("state", none(entry.fromState?.name), none(entry.toState?.name))
  if (state !== undefined) changes.push(state)
  const assignee = historyChange(
    "assignee",
    none(entry.fromAssignee?.name),
    none(entry.toAssignee?.name),
  )
  if (assignee !== undefined) changes.push(assignee)
  const priority = historyChange(
    "priority",
    entry.fromPriority === null ? "none" : priorityText(entry.fromPriority),
    entry.toPriority === null ? "none" : priorityText(entry.toPriority),
  )
  if (priority !== undefined) changes.push(priority)
  const estimate = historyChange(
    "estimate",
    numberText(entry.fromEstimate),
    numberText(entry.toEstimate),
  )
  if (estimate !== undefined) changes.push(estimate)
  const project = historyChange(
    "project",
    none(entry.fromProject?.name),
    none(entry.toProject?.name),
  )
  if (project !== undefined) changes.push(project)
  const cycle = historyChange(
    "cycle",
    entry.fromCycle === null
      ? "none"
      : none(entry.fromCycle.name ?? String(entry.fromCycle.number)),
    entry.toCycle === null ? "none" : none(entry.toCycle.name ?? String(entry.toCycle.number)),
  )
  if (cycle !== undefined) changes.push(cycle)
  const parent = historyChange(
    "parent",
    none(entry.fromParent?.identifier),
    none(entry.toParent?.identifier),
  )
  if (parent !== undefined) changes.push(parent)
  if (entry.addedLabels.length > 0) {
    changes.push(`added labels ${entry.addedLabels.map((label) => oneLine(label.name)).join(", ")}`)
  }
  if (entry.removedLabels.length > 0) {
    changes.push(
      `removed labels ${entry.removedLabels.map((label) => oneLine(label.name)).join(", ")}`,
    )
  }
  if (entry.archived === true) changes.push("archived")
  if (entry.archived === false) changes.push("unarchived")
  if (entry.trashed === true) changes.push("trashed")
  return changes
}

export function historyLine(entry: LinearIssueHistoryEntry): string {
  const actor = entry.actor === null ? "someone" : oneLine(entry.actor.name)
  const changes = historyChanges(entry)
  return `- ${entry.createdAt} by ${actor}: ${changes.length === 0 ? "no details" : changes.join("; ")}`
}

export function historyData(entry: LinearIssueHistoryEntry): ConnectorJson {
  return {
    id: entry.id,
    createdAt: entry.createdAt,
    actor: userRef(entry.actor),
    changes: historyChanges(entry),
    updatedDescription: entry.updatedDescription === true,
    addedLabels: entry.addedLabels.map((label) => ({ id: label.id, name: label.name })),
    removedLabels: entry.removedLabels.map((label) => ({ id: label.id, name: label.name })),
  }
}

export function attachmentData(attachment: LinearAttachment): ConnectorJson {
  return {
    id: attachment.id,
    title: attachment.title,
    subtitle: attachment.subtitle,
    url: attachment.url,
    sourceType: attachment.sourceType,
    createdAt: attachment.createdAt,
    creator: userRef(attachment.creator),
  }
}

export function attachmentLine(attachment: LinearAttachment): string {
  const creator = attachment.creator === null ? "" : ` by ${oneLine(attachment.creator.name)}`
  const subtitle = attachment.subtitle === null ? "" : ` · ${oneLine(attachment.subtitle)}`
  return `- ${oneLine(attachment.title)}${subtitle} · ${attachment.sourceType ?? "link"} · ${attachment.url}${creator}`
}

export function teamData(team: LinearTeam): ConnectorJson {
  return {
    id: team.id,
    key: team.key,
    name: team.name,
    description: team.description,
    visibility: team.visibility,
    archivedAt: team.archivedAt,
  }
}

export function teamLine(team: LinearTeam): string {
  const archive = team.archivedAt === null ? "" : " · archived"
  return `- ${team.key} ${oneLine(team.name)} · ${team.visibility}${archive}`
}

export function userData(user: LinearUser): ConnectorJson {
  return {
    id: user.id,
    name: user.name,
    displayName: user.displayName,
    email: user.email,
    active: user.active,
    isAssignable: user.isAssignable,
    isMentionable: user.isMentionable,
    guest: user.guest,
    url: user.url,
  }
}

export function userLine(user: LinearUser): string {
  const flags = [
    user.active ? "active" : "inactive",
    user.isAssignable ? "assignable" : undefined,
    user.isMentionable ? "mentionable" : undefined,
    user.guest ? "guest" : undefined,
  ].filter((flag): flag is string => flag !== undefined)
  return `- ${oneLine(user.name)} (${user.displayName}) · ${user.email} · ${flags.join(", ")}`
}

export function stateData(state: LinearWorkflowState): ConnectorJson {
  return {
    id: state.id,
    name: state.name,
    type: state.type,
    position: state.position,
    team: teamRef(state.team),
    archivedAt: state.archivedAt,
  }
}

export function stateLine(state: LinearWorkflowState): string {
  return `- ${oneLine(state.name)} · ${state.type} · position ${state.position} · team ${oneLine(state.team.name)}`
}

export function labelData(label: LinearLabel): ConnectorJson {
  return {
    id: label.id,
    name: label.name,
    color: label.color,
    description: label.description,
    team: label.team === null ? null : teamRef(label.team),
    parent: label.parent === null ? null : { id: label.parent.id, name: label.parent.name },
    isGroup: label.isGroup,
    archivedAt: label.archivedAt,
  }
}

export function labelLine(label: LinearLabel): string {
  const group = label.isGroup ? " (group)" : ""
  const team = label.team === null ? "" : ` · team ${oneLine(label.team.name)}`
  return `- ${oneLine(label.name)}${group} · ${label.color}${team}`
}

export function cycleData(cycle: LinearCycle): ConnectorJson {
  return {
    id: cycle.id,
    name: cycle.name,
    number: cycle.number,
    description: cycle.description,
    startsAt: cycle.startsAt,
    endsAt: cycle.endsAt,
    isActive: cycle.isActive,
    isFuture: cycle.isFuture,
    isPast: cycle.isPast,
    isNext: cycle.isNext,
    isPrevious: cycle.isPrevious,
    progress: cycle.progress,
    team: teamRef(cycle.team),
    archivedAt: cycle.archivedAt,
  }
}

export function cycleLine(cycle: LinearCycle): string {
  const name = cycle.name === null ? `Cycle ${cycle.number}` : oneLine(cycle.name)
  const state = cycle.isActive
    ? "active"
    : cycle.isNext
      ? "next"
      : cycle.isPrevious
        ? "previous"
        : cycle.isFuture
          ? "future"
          : cycle.isPast
            ? "past"
            : "unknown"
  return `- ${name} · team ${oneLine(cycle.team.name)} · ${cycle.startsAt} → ${cycle.endsAt} · ${state} · ${Math.round(cycle.progress * 100)}%`
}

export function projectData(project: LinearProject): ConnectorJson {
  return {
    id: project.id,
    name: project.name,
    slugId: project.slugId,
    description: project.description,
    status: { id: project.status.id, name: project.status.name, type: project.status.type },
    lead: userRef(project.lead),
    startDate: project.startDate,
    targetDate: project.targetDate,
    priority: project.priority,
    priorityLabel: project.priorityLabel,
    progress: project.progress,
    url: project.url,
    archivedAt: project.archivedAt,
    trashed: project.trashed ?? false,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    teams: project.teams.nodes.map((team) => teamRef(team)),
  }
}

export function projectLine(project: LinearProject): string {
  const lead = project.lead === null ? "" : ` · lead ${oneLine(project.lead.name)}`
  const archive = project.archivedAt === null ? "" : " · archived"
  return `- ${oneLine(project.name)} · ${oneLine(project.status.name)}${lead} · ${Math.round(project.progress * 100)}% · ${project.url}${archive}`
}

export function projectRefData(project: {
  readonly id: string
  readonly name: string
  readonly slugId: string
  readonly teams: {
    readonly nodes: readonly {
      readonly id: string
      readonly key: string
      readonly name: string
      readonly visibility: string
    }[]
  }
}) {
  return {
    id: project.id,
    name: project.name,
    slugId: project.slugId,
    teams: project.teams.nodes.map((team) => teamRef(team)),
  }
}

export function documentData(document: LinearDocumentSummary | LinearDocument) {
  return {
    id: document.id,
    title: document.title,
    url: document.url,
    slugId: document.slugId,
    team: document.team === null ? null : teamRef(document.team),
    project: document.project === null ? null : projectRefData(document.project),
    issue: document.issue === null ? null : issueRefData(document.issue),
    parentDocument:
      document.parentDocument === null
        ? null
        : { id: document.parentDocument.id, title: document.parentDocument.title },
    personalUser: userRef(document.personalUser),
    isWorkspaceLevel: document.isWorkspaceLevel,
    archivedAt: document.archivedAt,
    trashed: document.trashed ?? false,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  }
}

export function documentLocation(document: LinearDocumentSummary | LinearDocument): string {
  const parts: string[] = []
  if (document.isWorkspaceLevel) parts.push("workspace")
  if (document.team !== null) {
    parts.push(`team ${oneLine(document.team.name)} (${document.team.visibility})`)
  }
  if (document.project !== null) parts.push(`project ${oneLine(document.project.name)}`)
  if (document.issue !== null) parts.push(`issue ${document.issue.identifier}`)
  if (document.parentDocument !== null) {
    parts.push(`under ${oneLine(document.parentDocument.title)}`)
  }
  if (document.personalUser !== null) {
    parts.push(`personal to ${oneLine(document.personalUser.name)}`)
  }
  return parts.length === 0 ? "unknown place" : parts.join(" · ")
}

export function documentLine(document: LinearDocumentSummary): string {
  return `- ${oneLine(document.title)} · ${documentLocation(document)} · updated ${document.updatedAt} · ${document.url}`
}

export function teamAudience(team: { readonly id: string; readonly visibility: string }): string {
  return `team:${team.id}:${team.visibility}`
}

export function projectAudience(project: {
  readonly id: string
  readonly teams: {
    readonly nodes: readonly {
      readonly id: string
      readonly visibility: string
    }[]
  }
}): string {
  const teams = project.teams.nodes
    .map((team) => `${team.id}:${team.visibility}`)
    .sort()
    .join(",")
  return `project:${project.id}:${teams}`
}

export function issueAudience(issue: {
  readonly id: string
  readonly team: { readonly id: string; readonly visibility: string } | null
}): string {
  const team = issue.team === null ? "" : `${issue.team.id}:${issue.team.visibility}`
  return `issue:${issue.id}:${team}`
}

export function documentAudience(document: LinearDocumentSummary | LinearDocument): string {
  if (document.isWorkspaceLevel) return "workspace"
  if (document.personalUser !== null) return `personal:${document.personalUser.id}`
  if (document.team !== null) return teamAudience(document.team)
  if (document.project !== null) return projectAudience(document.project)
  if (document.issue !== null) return issueAudience(document.issue)
  if (document.parentDocument !== null) return `parent:${document.parentDocument.id}`
  return "unknown"
}

export function pageData(page: {
  readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null }
}): { readonly nextCursor: string | null; readonly hasMore: boolean } {
  return {
    nextCursor: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null,
    hasMore: page.pageInfo.hasNextPage,
  }
}

export function pageNote(
  page: { readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null } },
  shown: number,
): string {
  if (shown === 0) return "Shown none."
  if (page.pageInfo.hasNextPage && page.pageInfo.endCursor !== null) {
    return `Shown ${shown}; call again with cursor ${page.pageInfo.endCursor} for more.`
  }
  return `Shown ${shown}.`
}

const NOTE_ROOM = 160

export interface FittedBody {
  readonly text: string
  readonly shown: number
}

export function fittedBody(
  label: string,
  body: string,
  offset: number,
  room: number,
  again: (next: number) => string,
): FittedBody {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > body.length) {
    throw new Error(`offset must be from 0 to ${body.length}, the length of the text`)
  }
  const space = room - untrusted(label, "").length - NOTE_ROOM
  if (space < 1) throw new Error("the result has no room for the text")
  const part = body.slice(offset, offset + space)
  const next = offset + part.length
  const framed = untrusted(label, part)
  return {
    text:
      next < body.length
        ? `${framed}\n[${body.length - next} more characters: ${again(next)}]`
        : framed,
    shown: part.length,
  }
}
