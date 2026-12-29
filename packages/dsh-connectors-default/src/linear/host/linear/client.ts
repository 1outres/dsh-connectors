import type { ConnectorJson, ConnectorJsonObject } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import {
  CommentSchema,
  CyclePageSchema,
  CycleSchema,
  DocumentPageSchema,
  DocumentSchema,
  DocumentSummarySchema,
  IssueAttachmentsSchema,
  IssueChildrenSchema,
  IssueCommentsSchema,
  IssueDetailsSchema,
  IssueHistorySchema,
  IssuePageSchema,
  IssueRelationsSchema,
  IssueSummarySchema,
  IssueWithChildrenSchema,
  LabelPageSchema,
  LabelSchema,
  type LinearComment,
  type LinearCycle,
  type LinearCyclePage,
  type LinearDocument,
  type LinearDocumentPage,
  type LinearDocumentSummary,
  type LinearIssueAttachments,
  type LinearIssueChildren,
  type LinearIssueComments,
  type LinearIssueDetails,
  type LinearIssueHistory,
  type LinearIssuePage,
  type LinearIssueRelations,
  type LinearIssueSummary,
  type LinearIssueWithChildren,
  type LinearLabel,
  type LinearLabelPage,
  type LinearNotificationPage,
  type LinearProject,
  type LinearProjectPage,
  type LinearTeam,
  type LinearTeamMembers,
  type LinearTeamPage,
  type LinearUser,
  type LinearUserPage,
  type LinearViewer,
  type LinearWorkflowState,
  type LinearWorkflowStatePage,
  NotificationPageSchema,
  ProjectPageSchema,
  ProjectSchema,
  TeamMembersSchema,
  TeamPageSchema,
  UserPageSchema,
  UserSchema,
  ViewerSchema,
  WorkflowStatePageSchema,
  WorkflowStateSchema,
} from "./answers"
import type { LinearApi } from "./api"
import { LinearError } from "./failure"

const PAGE_INFO = "pageInfo { hasNextPage endCursor }"
const ISSUE_SUMMARY = `id identifier title state { id name type } assignee { id name } priority priorityLabel updatedAt createdAt url archivedAt trashed team { id key name visibility }`
const ISSUE_REF = `id identifier title url state { id name type } team { id key name visibility }`
const ISSUE_DETAILS = `${ISSUE_SUMMARY} dueDate description estimate project { id name slugId } cycle { id name number } parent { ${ISSUE_REF} } labels(first: 100) { nodes { id name } } creator { id name }`
const ISSUE_HISTORY_ENTRY = `id createdAt actor { id name } updatedDescription fromTitle toTitle fromState { id name type } toState { id name type } fromAssignee { id name } toAssignee { id name } fromPriority toPriority fromEstimate toEstimate fromProject { id name slugId } toProject { id name slugId } fromCycle { id name number } toCycle { id name number } fromParent { ${ISSUE_REF} } toParent { ${ISSUE_REF} } addedLabels { id name } removedLabels { id name } archived trashed`
const TEAM_FIELDS = "id key name description visibility archivedAt"
const USER_FIELDS = "id name displayName email active isAssignable isMentionable guest url"
const WORKFLOW_STATE_FIELDS = "id name type position team { id key name visibility } archivedAt"
const LABEL_FIELDS =
  "id name color description team { id key name visibility } parent { id name } isGroup archivedAt"
const CYCLE_FIELDS =
  "id name number description startsAt endsAt isActive isFuture isPast isNext isPrevious progress team { id key name visibility } archivedAt"
const PROJECT_FIELDS =
  "id name slugId description content status { id name type } lead { id name } startDate targetDate priority priorityLabel progress url archivedAt trashed createdAt updatedAt teams(first: 100) { nodes { id key name visibility } }"
const DOCUMENT_PROJECT = "id name slugId teams(first: 100) { nodes { id key name visibility } }"
const DOCUMENT_SUMMARY_FIELDS = `id title url slugId team { id key name visibility } project { ${DOCUMENT_PROJECT} } issue { ${ISSUE_REF} } parentDocument { id title } personalUser { id name } isWorkspaceLevel archivedAt trashed createdAt updatedAt`
const DOCUMENT_FIELDS = `${DOCUMENT_SUMMARY_FIELDS} content creator { id name } updatedBy { id name }`

const VIEWER_QUERY = `query Viewer {
  viewer {
    id
    name
    email
    organization {
      id
      name
      urlKey
    }
  }
}`

const TEAMS_QUERY = `query Teams($filter: TeamFilter, $first: Int!, $after: String, $includeArchived: Boolean) {
  teams(filter: $filter, first: $first, after: $after, includeArchived: $includeArchived) {
    nodes { ${TEAM_FIELDS} }
    ${PAGE_INFO}
  }
}`

const TEAM_MEMBERS_QUERY = `query TeamMembers($team: String!, $filter: UserFilter, $first: Int!, $after: String, $includeDisabled: Boolean) {
  team(id: $team) {
    ${TEAM_FIELDS}
    members(first: $first, after: $after, filter: $filter, includeDisabled: $includeDisabled) {
      nodes { ${USER_FIELDS} }
      ${PAGE_INFO}
    }
  }
}`

const USERS_QUERY = `query Users($filter: UserFilter, $first: Int!, $after: String, $includeDisabled: Boolean) {
  users(filter: $filter, first: $first, after: $after, includeDisabled: $includeDisabled) {
    nodes { ${USER_FIELDS} }
    ${PAGE_INFO}
  }
}`

const USER_QUERY = `query User($id: String!) {
  user(id: $id) { ${USER_FIELDS} }
}`

const WORKFLOW_STATES_QUERY = `query WorkflowStates($filter: WorkflowStateFilter, $first: Int!, $after: String) {
  workflowStates(filter: $filter, first: $first, after: $after) {
    nodes { ${WORKFLOW_STATE_FIELDS} }
    ${PAGE_INFO}
  }
}`

const WORKFLOW_STATE_QUERY = `query WorkflowState($id: String!) {
  workflowState(id: $id) { ${WORKFLOW_STATE_FIELDS} }
}`

const ISSUE_LABELS_QUERY = `query IssueLabels($filter: IssueLabelFilter, $first: Int!, $after: String) {
  issueLabels(filter: $filter, first: $first, after: $after) {
    nodes { ${LABEL_FIELDS} }
    ${PAGE_INFO}
  }
}`

const CYCLES_QUERY = `query Cycles($filter: CycleFilter, $first: Int!, $after: String) {
  cycles(filter: $filter, first: $first, after: $after) {
    nodes { ${CYCLE_FIELDS} }
    ${PAGE_INFO}
  }
}`

const CYCLE_QUERY = `query Cycle($id: String!) {
  cycle(id: $id) { ${CYCLE_FIELDS} }
}`

const PROJECTS_QUERY = `query Projects($filter: ProjectFilter, $first: Int!, $after: String, $includeArchived: Boolean) {
  projects(filter: $filter, first: $first, after: $after, includeArchived: $includeArchived) {
    nodes { ${PROJECT_FIELDS} }
    ${PAGE_INFO}
  }
}`

const PROJECT_QUERY = `query Project($id: String!) {
  project(id: $id) { ${PROJECT_FIELDS} }
}`

const DOCUMENTS_QUERY = `query Documents($filter: DocumentFilter, $first: Int!, $after: String, $includeArchived: Boolean) {
  documents(filter: $filter, first: $first, after: $after, includeArchived: $includeArchived) {
    nodes { ${DOCUMENT_SUMMARY_FIELDS} }
    ${PAGE_INFO}
  }
}`

const DOCUMENT_QUERY = `query Document($id: String!) {
  document(id: $id) { ${DOCUMENT_FIELDS} }
}`

const COMMENT_FIELDS = "id body url createdAt updatedAt parentId resolvedAt user { id name }"

const ISSUE_CREATE_MUTATION = `mutation IssueCreate($input: IssueCreateInput!) {
  issueCreate(input: $input) {
    success
    issue { ${ISSUE_DETAILS} }
  }
}`

const ISSUE_UPDATE_MUTATION = `mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) {
    success
    issue { ${ISSUE_DETAILS} }
  }
}`

const ISSUE_ARCHIVE_MUTATION = `mutation IssueArchive($id: String!) {
  issueArchive(id: $id) {
    success
    entity { ${ISSUE_SUMMARY} }
  }
}`

const ISSUE_DELETE_MUTATION = `mutation IssueDelete($id: String!) {
  issueDelete(id: $id) {
    success
    entity { ${ISSUE_SUMMARY} }
  }
}`

const COMMENT_CREATE_MUTATION = `mutation CommentCreate($input: CommentCreateInput!) {
  commentCreate(input: $input) {
    success
    comment { ${COMMENT_FIELDS} }
  }
}`

const LABEL_CREATE_MUTATION = `mutation IssueLabelCreate($input: IssueLabelCreateInput!) {
  issueLabelCreate(input: $input) {
    success
    issueLabel { ${LABEL_FIELDS} }
  }
}`

const PROJECT_CREATE_MUTATION = `mutation ProjectCreate($input: ProjectCreateInput!) {
  projectCreate(input: $input) {
    success
    project { ${PROJECT_FIELDS} }
  }
}`

const PROJECT_UPDATE_MUTATION = `mutation ProjectUpdate($id: String!, $input: ProjectUpdateInput!) {
  projectUpdate(id: $id, input: $input) {
    success
    project { ${PROJECT_FIELDS} }
  }
}`

const PROJECT_DELETE_MUTATION = `mutation ProjectDelete($id: String!) {
  projectDelete(id: $id) {
    success
    entity { ${PROJECT_FIELDS} }
  }
}`

const DOCUMENT_CREATE_MUTATION = `mutation DocumentCreate($input: DocumentCreateInput!) {
  documentCreate(input: $input) {
    success
    document { ${DOCUMENT_FIELDS} }
  }
}`

const DOCUMENT_UPDATE_MUTATION = `mutation DocumentUpdate($id: String!, $input: DocumentUpdateInput!) {
  documentUpdate(id: $id, input: $input) {
    success
    document { ${DOCUMENT_FIELDS} }
  }
}`

const DOCUMENT_DELETE_MUTATION = `mutation DocumentDelete($id: String!) {
  documentDelete(id: $id) {
    success
    entity { ${DOCUMENT_SUMMARY_FIELDS} }
  }
}`

const NOTIFICATIONS_QUERY = `fragment IssueNotification on IssueNotification {
  issue { id identifier title url team { id key name visibility } state { id name type } }
  comment { id body url }
}
query Notifications($filter: NotificationFilter, $first: Int!, $after: String) {
  notifications(filter: $filter, first: $first, after: $after) {
    nodes {
      id
      type
      category
      createdAt
      updatedAt
      readAt
      actor { id name }
      ...IssueNotification
    }
    pageInfo { hasNextPage endCursor }
  }
}`

const SEARCH_ISSUES_QUERY = `query SearchIssues($term: String!, $teamId: String, $includeComments: Boolean, $includeArchived: Boolean, $first: Int!, $after: String) {
  searchIssues(term: $term, teamId: $teamId, includeComments: $includeComments, includeArchived: $includeArchived, first: $first, after: $after) {
    nodes { ${ISSUE_SUMMARY} }
    ${PAGE_INFO}
  }
}`

const ISSUES_QUERY = `query Issues($filter: IssueFilter, $first: Int!, $after: String, $includeArchived: Boolean) {
  issues(filter: $filter, first: $first, after: $after, includeArchived: $includeArchived, orderBy: updatedAt) {
    nodes { ${ISSUE_SUMMARY} }
    ${PAGE_INFO}
  }
}`

const ISSUE_QUERY = `query Issue($id: String!) {
  issue(id: $id) { ${ISSUE_DETAILS} }
}`

const ISSUE_WITH_CHILDREN_QUERY = `query IssueWithChildren($id: String!) {
  issue(id: $id) {
    ${ISSUE_SUMMARY}
    children(first: 250) {
      nodes { ${ISSUE_SUMMARY} }
      ${PAGE_INFO}
    }
  }
}`

const ISSUE_COMMENTS_QUERY = `query IssueComments($id: String!, $first: Int!, $after: String) {
  issue(id: $id) {
    ${ISSUE_SUMMARY}
    comments(first: $first, after: $after) {
      nodes { id body url createdAt updatedAt parentId resolvedAt user { id name } }
      ${PAGE_INFO}
    }
  }
}`

const ISSUE_CHILDREN_QUERY = `query IssueChildren($id: String!, $first: Int!, $after: String) {
  issue(id: $id) {
    ${ISSUE_SUMMARY}
    children(first: $first, after: $after) {
      nodes { ${ISSUE_SUMMARY} }
      ${PAGE_INFO}
    }
  }
}`

const ISSUE_RELATIONS_QUERY = `query IssueRelations($id: String!, $first: Int!, $outgoingAfter: String, $incomingAfter: String) {
  issue(id: $id) {
    ${ISSUE_SUMMARY}
    relations(first: $first, after: $outgoingAfter) {
      nodes { id type issue { ${ISSUE_REF} } relatedIssue { ${ISSUE_REF} } }
      ${PAGE_INFO}
    }
    inverseRelations(first: $first, after: $incomingAfter) {
      nodes { id type issue { ${ISSUE_REF} } relatedIssue { ${ISSUE_REF} } }
      ${PAGE_INFO}
    }
  }
}`

const ISSUE_HISTORY_QUERY = `query IssueHistory($id: String!, $first: Int!, $after: String) {
  issue(id: $id) {
    ${ISSUE_SUMMARY}
    history(first: $first, after: $after) {
      nodes { ${ISSUE_HISTORY_ENTRY} }
      ${PAGE_INFO}
    }
  }
}`

const ISSUE_ATTACHMENTS_QUERY = `query IssueAttachments($id: String!, $first: Int!, $after: String) {
  issue(id: $id) {
    ${ISSUE_SUMMARY}
    attachments(first: $first, after: $after) {
      nodes { id title subtitle url sourceType createdAt creator { id name } }
      ${PAGE_INFO}
    }
  }
}`

function parsed<T>(schema: z.ZodType<T>, value: unknown, where: string): T {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  const path = issue?.path.join(".") ?? "the answer"
  throw new LinearError({
    kind: "unexpected",
    where,
    problem: `${path}: ${issue?.message ?? "it is not the expected shape"}`,
  })
}

const ViewerAnswerSchema = z.object({ viewer: ViewerSchema }).strip()
const TeamsAnswerSchema = z.object({ teams: TeamPageSchema }).strip()
const UsersAnswerSchema = z.object({ users: UserPageSchema }).strip()
const UserAnswerSchema = z.object({ user: UserSchema }).strip()
const WorkflowStatesAnswerSchema = z.object({ workflowStates: WorkflowStatePageSchema }).strip()
const WorkflowStateAnswerSchema = z.object({ workflowState: WorkflowStateSchema }).strip()
const IssueLabelsAnswerSchema = z.object({ issueLabels: LabelPageSchema }).strip()
const CyclesAnswerSchema = z.object({ cycles: CyclePageSchema }).strip()
const CycleAnswerSchema = z.object({ cycle: CycleSchema }).strip()
const ProjectsAnswerSchema = z.object({ projects: ProjectPageSchema }).strip()
const ProjectAnswerSchema = z.object({ project: ProjectSchema }).strip()
const DocumentsAnswerSchema = z.object({ documents: DocumentPageSchema }).strip()
const DocumentAnswerSchema = z.object({ document: DocumentSchema }).strip()
const IssueCreateAnswerSchema = z
  .object({
    issueCreate: z
      .object({
        success: z.boolean(),
        issue: IssueDetailsSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const IssueUpdateAnswerSchema = z
  .object({
    issueUpdate: z
      .object({
        success: z.boolean(),
        issue: IssueDetailsSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const IssueArchiveAnswerSchema = z
  .object({
    issueArchive: z
      .object({
        success: z.boolean(),
        entity: IssueSummarySchema.nullable(),
      })
      .strip(),
  })
  .strip()
const IssueDeleteAnswerSchema = z
  .object({
    issueDelete: z
      .object({
        success: z.boolean(),
        entity: IssueSummarySchema.nullable(),
      })
      .strip(),
  })
  .strip()
const CommentCreateAnswerSchema = z
  .object({
    commentCreate: z
      .object({
        success: z.boolean(),
        comment: CommentSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const LabelCreateAnswerSchema = z
  .object({
    issueLabelCreate: z
      .object({
        success: z.boolean(),
        issueLabel: LabelSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const ProjectCreateAnswerSchema = z
  .object({
    projectCreate: z
      .object({
        success: z.boolean(),
        project: ProjectSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const ProjectUpdateAnswerSchema = z
  .object({
    projectUpdate: z
      .object({
        success: z.boolean(),
        project: ProjectSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const ProjectDeleteAnswerSchema = z
  .object({
    projectDelete: z
      .object({
        success: z.boolean(),
        entity: ProjectSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const DocumentCreateAnswerSchema = z
  .object({
    documentCreate: z
      .object({
        success: z.boolean(),
        document: DocumentSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const DocumentUpdateAnswerSchema = z
  .object({
    documentUpdate: z
      .object({
        success: z.boolean(),
        document: DocumentSchema.nullable(),
      })
      .strip(),
  })
  .strip()
const DocumentDeleteAnswerSchema = z
  .object({
    documentDelete: z
      .object({
        success: z.boolean(),
        entity: DocumentSummarySchema.nullable(),
      })
      .strip(),
  })
  .strip()
const NotificationsAnswerSchema = z.object({ notifications: NotificationPageSchema }).strip()
const SearchIssuesAnswerSchema = z.object({ searchIssues: IssuePageSchema }).strip()
const IssuesAnswerSchema = z.object({ issues: IssuePageSchema }).strip()
const IssueAnswerSchema = z.object({ issue: IssueDetailsSchema }).strip()

export interface LinearSearchIssuesRequest {
  readonly term: string
  readonly teamId?: string
  readonly includeComments?: boolean
  readonly includeArchived?: boolean
  readonly first: number
  readonly after?: string
}

export interface LinearListIssuesRequest {
  readonly teamId?: string
  readonly assigneeId?: string
  readonly assigneeNone?: boolean
  readonly stateId?: string
  readonly projectId?: string
  readonly cycleId?: string
  readonly labelId?: string
  readonly priority?: number
  readonly title?: string
  readonly updatedSince?: string
  readonly includeArchived?: boolean
  readonly first: number
  readonly after?: string
}

export interface LinearPageRequest {
  readonly first: number
  readonly after?: string
}

export interface LinearRelationsRequest {
  readonly first: number
  readonly outgoingAfter?: string
  readonly incomingAfter?: string
}

export interface LinearUsersRequest extends LinearPageRequest {
  readonly query?: string
  readonly includeDisabled?: boolean
}

export interface LinearCyclesRequest extends LinearPageRequest {
  readonly teamId?: string
  readonly status?: "active" | "next" | "previous" | "future" | "past"
}

export interface LinearProjectsRequest extends LinearPageRequest {
  readonly teamId?: string
  readonly query?: string
  readonly includeArchived?: boolean
}

export interface LinearDocumentsRequest extends LinearPageRequest {
  readonly teamId?: string
  readonly projectId?: string
  readonly issueId?: string
  readonly query?: string
  readonly includeArchived?: boolean
}

export interface LinearLabelsRequest extends LinearPageRequest {
  readonly ids?: readonly string[]
  readonly teamId?: string
  readonly query?: string
}

export interface LinearWorkflowStatesRequest extends LinearPageRequest {
  readonly teamId?: string
}

function filterOf(request: LinearListIssuesRequest): Readonly<Record<string, ConnectorJson>> {
  const filter: Record<string, ConnectorJson> = {}
  if (request.teamId !== undefined) filter.team = { id: { eq: request.teamId } }
  if (request.assigneeNone === true) filter.assignee = { null: true }
  if (request.assigneeId !== undefined) filter.assignee = { id: { eq: request.assigneeId } }
  if (request.stateId !== undefined) filter.state = { id: { eq: request.stateId } }
  if (request.projectId !== undefined) filter.project = { id: { eq: request.projectId } }
  if (request.cycleId !== undefined) filter.cycle = { id: { eq: request.cycleId } }
  if (request.labelId !== undefined) filter.labels = { id: { eq: request.labelId } }
  if (request.priority !== undefined) filter.priority = { eq: request.priority }
  if (request.title !== undefined) filter.title = { containsIgnoreCase: request.title }
  if (request.updatedSince !== undefined) filter.updatedAt = { gte: request.updatedSince }
  return filter
}

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function teamFilterOf(value: string): ConnectorJson {
  return UUID_SHAPE.test(value) ? { id: { eq: value } } : { key: { eqIgnoreCase: value } }
}

function pageVariables(request: LinearPageRequest): Readonly<Record<string, ConnectorJson>> {
  return {
    first: request.first,
    ...(request.after === undefined ? {} : { after: request.after }),
  }
}

function userFilterOf(
  query: string | undefined,
): Readonly<Record<string, ConnectorJson>> | undefined {
  if (query === undefined || query.trim() === "") return undefined
  return {
    or: [
      { name: { containsIgnoreCase: query } },
      { displayName: { containsIgnoreCase: query } },
      { email: { containsIgnoreCase: query } },
    ],
  }
}

function between(
  base: Readonly<Record<string, ConnectorJson>>,
  extra: Readonly<Record<string, ConnectorJson | undefined>>,
): Readonly<Record<string, ConnectorJson>> {
  const result: Record<string, ConnectorJson> = { ...base }
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined) result[key] = value
  }
  return result
}

export interface LinearClient {
  viewer(signal: AbortSignal): Promise<LinearViewer>
  findTeam(value: string, signal: AbortSignal): Promise<LinearTeam>
  teams(request: LinearPageRequest, signal: AbortSignal): Promise<LinearTeamPage>
  users(request: LinearUsersRequest, signal: AbortSignal): Promise<LinearUserPage>
  user(id: string, signal: AbortSignal): Promise<LinearUser>
  teamMembers(
    teamId: string,
    request: LinearUsersRequest,
    signal: AbortSignal,
  ): Promise<LinearTeamMembers>
  workflowStates(
    request: LinearWorkflowStatesRequest,
    signal: AbortSignal,
  ): Promise<LinearWorkflowStatePage>
  workflowState(id: string, signal: AbortSignal): Promise<LinearWorkflowState>
  labels(request: LinearLabelsRequest, signal: AbortSignal): Promise<LinearLabelPage>
  cycles(request: LinearCyclesRequest, signal: AbortSignal): Promise<LinearCyclePage>
  cycle(id: string, signal: AbortSignal): Promise<LinearCycle>
  projects(request: LinearProjectsRequest, signal: AbortSignal): Promise<LinearProjectPage>
  project(id: string, signal: AbortSignal): Promise<LinearProject>
  documents(request: LinearDocumentsRequest, signal: AbortSignal): Promise<LinearDocumentPage>
  document(id: string, signal: AbortSignal): Promise<LinearDocument>
  searchIssues(request: LinearSearchIssuesRequest, signal: AbortSignal): Promise<LinearIssuePage>
  issues(request: LinearListIssuesRequest, signal: AbortSignal): Promise<LinearIssuePage>
  issue(id: string, signal: AbortSignal): Promise<LinearIssueDetails>
  issueWithChildren(id: string, signal: AbortSignal): Promise<LinearIssueWithChildren>
  comments(
    id: string,
    request: LinearPageRequest,
    signal: AbortSignal,
  ): Promise<LinearIssueComments>
  children(
    id: string,
    request: LinearPageRequest,
    signal: AbortSignal,
  ): Promise<LinearIssueChildren>
  relations(
    id: string,
    request: LinearRelationsRequest,
    signal: AbortSignal,
  ): Promise<LinearIssueRelations>
  history(id: string, request: LinearPageRequest, signal: AbortSignal): Promise<LinearIssueHistory>
  attachments(
    id: string,
    request: LinearPageRequest,
    signal: AbortSignal,
  ): Promise<LinearIssueAttachments>
  issueCreate(input: ConnectorJsonObject, signal: AbortSignal): Promise<LinearIssueDetails>
  issueUpdate(
    id: string,
    input: ConnectorJsonObject,
    signal: AbortSignal,
  ): Promise<LinearIssueDetails>
  archiveIssue(id: string, signal: AbortSignal): Promise<LinearIssueSummary>
  deleteIssue(id: string, signal: AbortSignal): Promise<LinearIssueSummary>
  createComment(input: ConnectorJsonObject, signal: AbortSignal): Promise<LinearComment>
  labelCreate(input: ConnectorJsonObject, signal: AbortSignal): Promise<LinearLabel>
  projectCreate(input: ConnectorJsonObject, signal: AbortSignal): Promise<LinearProject>
  projectUpdate(id: string, input: ConnectorJsonObject, signal: AbortSignal): Promise<LinearProject>
  deleteProject(id: string, signal: AbortSignal): Promise<LinearProject>
  documentCreate(input: ConnectorJsonObject, signal: AbortSignal): Promise<LinearDocument>
  documentUpdate(
    id: string,
    input: ConnectorJsonObject,
    signal: AbortSignal,
  ): Promise<LinearDocument>
  deleteDocument(id: string, signal: AbortSignal): Promise<LinearDocumentSummary>
  notifications(
    request: LinearNotificationsRequest,
    signal: AbortSignal,
  ): Promise<LinearNotificationPage>
}

export interface LinearNotificationsRequest {
  readonly first: number
  readonly after?: string
  readonly createdAt?: string
}

function resultOf<T>(success: boolean, value: T | null, what: string): T {
  if (!success || value === null) {
    throw new LinearError({
      kind: "failed",
      status: 200,
      messages: [`Linear did not ${what}`],
    })
  }
  return value
}

export function createLinearClient(api: LinearApi): LinearClient {
  return {
    async viewer(signal) {
      const data = await api.call({ name: "Viewer", query: VIEWER_QUERY, variables: {} }, signal)
      return parsed(ViewerAnswerSchema, data, "Viewer").viewer
    },
    async findTeam(value, signal) {
      const variables: Record<string, ConnectorJson> = {
        filter: teamFilterOf(value),
        first: 2,
        includeArchived: true,
      }
      const data = await api.call({ name: "Teams", query: TEAMS_QUERY, variables }, signal)
      const team = parsed(TeamsAnswerSchema, data, "Teams").teams.nodes[0]
      if (team === undefined) {
        throw new LinearError({ kind: "not-found", status: 200, messages: [] })
      }
      return team
    },
    async teams(request, signal) {
      const data = await api.call(
        { name: "Teams", query: TEAMS_QUERY, variables: pageVariables(request) },
        signal,
      )
      return parsed(TeamsAnswerSchema, data, "Teams").teams
    },
    async users(request, signal) {
      const filter = userFilterOf(request.query)
      const variables = between(pageVariables(request), {
        ...(filter === undefined ? {} : { filter }),
        ...(request.includeDisabled === true ? { includeDisabled: true } : {}),
      })
      const data = await api.call({ name: "Users", query: USERS_QUERY, variables }, signal)
      return parsed(UsersAnswerSchema, data, "Users").users
    },
    async user(id, signal) {
      const data = await api.call({ name: "User", query: USER_QUERY, variables: { id } }, signal)
      return parsed(UserAnswerSchema, data, "User").user
    },
    async teamMembers(teamId, request, signal) {
      const filter = userFilterOf(request.query)
      const variables = between(
        { ...pageVariables(request), team: teamId },
        {
          ...(filter === undefined ? {} : { filter }),
          ...(request.includeDisabled === true ? { includeDisabled: true } : {}),
        },
      )
      const data = await api.call(
        { name: "TeamMembers", query: TEAM_MEMBERS_QUERY, variables },
        signal,
      )
      return parsed(TeamMembersSchema, data, "TeamMembers")
    },
    async workflowStates(request, signal) {
      const filter =
        request.teamId === undefined ? undefined : { team: { id: { eq: request.teamId } } }
      const variables = between(pageVariables(request), {
        ...(filter === undefined ? {} : { filter }),
      })
      const data = await api.call(
        { name: "WorkflowStates", query: WORKFLOW_STATES_QUERY, variables },
        signal,
      )
      return parsed(WorkflowStatesAnswerSchema, data, "WorkflowStates").workflowStates
    },
    async workflowState(id, signal) {
      const data = await api.call(
        { name: "WorkflowState", query: WORKFLOW_STATE_QUERY, variables: { id } },
        signal,
      )
      return parsed(WorkflowStateAnswerSchema, data, "WorkflowState").workflowState
    },
    async labels(request, signal) {
      const filter: Record<string, ConnectorJson> =
        request.ids !== undefined
          ? { id: { in: [...request.ids] } }
          : {
              ...(request.teamId === undefined ? {} : { team: { id: { eq: request.teamId } } }),
              ...(request.query === undefined
                ? {}
                : { name: { containsIgnoreCase: request.query } }),
            }
      const variables = between(pageVariables(request), { filter })
      const data = await api.call(
        { name: "IssueLabels", query: ISSUE_LABELS_QUERY, variables },
        signal,
      )
      return parsed(IssueLabelsAnswerSchema, data, "IssueLabels").issueLabels
    },
    async cycles(request, signal) {
      const filter: Record<string, ConnectorJson> = {}
      if (request.teamId !== undefined) filter.team = { id: { eq: request.teamId } }
      if (request.status === "active") filter.isActive = { eq: true }
      if (request.status === "next") filter.isNext = { eq: true }
      if (request.status === "previous") filter.isPrevious = { eq: true }
      if (request.status === "future") filter.isFuture = { eq: true }
      if (request.status === "past") filter.isPast = { eq: true }
      const variables = between(pageVariables(request), { filter })
      const data = await api.call({ name: "Cycles", query: CYCLES_QUERY, variables }, signal)
      return parsed(CyclesAnswerSchema, data, "Cycles").cycles
    },
    async cycle(id, signal) {
      const data = await api.call({ name: "Cycle", query: CYCLE_QUERY, variables: { id } }, signal)
      return parsed(CycleAnswerSchema, data, "Cycle").cycle
    },
    async projects(request, signal) {
      const filter: Record<string, ConnectorJson> = {}
      if (request.teamId !== undefined) {
        filter.accessibleTeams = { id: { eq: request.teamId } }
      }
      if (request.query !== undefined) filter.name = { containsIgnoreCase: request.query }
      const variables = between(pageVariables(request), {
        filter,
        ...(request.includeArchived === undefined
          ? {}
          : { includeArchived: request.includeArchived }),
      })
      const data = await api.call({ name: "Projects", query: PROJECTS_QUERY, variables }, signal)
      return parsed(ProjectsAnswerSchema, data, "Projects").projects
    },
    async project(id, signal) {
      const data = await api.call(
        { name: "Project", query: PROJECT_QUERY, variables: { id } },
        signal,
      )
      return parsed(ProjectAnswerSchema, data, "Project").project
    },
    async documents(request, signal) {
      const filter: Record<string, ConnectorJson> = {}
      if (request.teamId !== undefined) filter.team = { id: { eq: request.teamId } }
      if (request.projectId !== undefined) filter.project = { id: { eq: request.projectId } }
      if (request.issueId !== undefined) filter.issue = { id: { eq: request.issueId } }
      if (request.query !== undefined) filter.title = { containsIgnoreCase: request.query }
      const variables = between(pageVariables(request), {
        filter,
        ...(request.includeArchived === undefined
          ? {}
          : { includeArchived: request.includeArchived }),
      })
      const data = await api.call({ name: "Documents", query: DOCUMENTS_QUERY, variables }, signal)
      return parsed(DocumentsAnswerSchema, data, "Documents").documents
    },
    async document(id, signal) {
      const data = await api.call(
        { name: "Document", query: DOCUMENT_QUERY, variables: { id } },
        signal,
      )
      return parsed(DocumentAnswerSchema, data, "Document").document
    },
    async searchIssues(request, signal) {
      const variables: Record<string, ConnectorJson> = {
        term: request.term,
        ...pageVariables(request),
        ...(request.teamId === undefined ? {} : { teamId: request.teamId }),
        ...(request.includeComments === undefined
          ? {}
          : { includeComments: request.includeComments }),
        ...(request.includeArchived === undefined
          ? {}
          : { includeArchived: request.includeArchived }),
      }
      const data = await api.call(
        { name: "SearchIssues", query: SEARCH_ISSUES_QUERY, variables },
        signal,
      )
      return parsed(SearchIssuesAnswerSchema, data, "SearchIssues").searchIssues
    },
    async issues(request, signal) {
      const variables: Record<string, ConnectorJson> = {
        filter: filterOf(request),
        ...pageVariables(request),
        ...(request.includeArchived === undefined
          ? {}
          : { includeArchived: request.includeArchived }),
      }
      const data = await api.call({ name: "Issues", query: ISSUES_QUERY, variables }, signal)
      return parsed(IssuesAnswerSchema, data, "Issues").issues
    },
    async issue(id, signal) {
      const data = await api.call({ name: "Issue", query: ISSUE_QUERY, variables: { id } }, signal)
      return parsed(IssueAnswerSchema, data, "Issue").issue
    },
    async issueWithChildren(id, signal) {
      const data = await api.call(
        { name: "IssueWithChildren", query: ISSUE_WITH_CHILDREN_QUERY, variables: { id } },
        signal,
      )
      return parsed(IssueWithChildrenSchema, data, "IssueWithChildren").issue
    },
    async comments(id, request, signal) {
      const data = await api.call(
        {
          name: "IssueComments",
          query: ISSUE_COMMENTS_QUERY,
          variables: { id, ...pageVariables(request) },
        },
        signal,
      )
      return parsed(IssueCommentsSchema, data, "IssueComments").issue
    },
    async children(id, request, signal) {
      const data = await api.call(
        {
          name: "IssueChildren",
          query: ISSUE_CHILDREN_QUERY,
          variables: { id, ...pageVariables(request) },
        },
        signal,
      )
      return parsed(IssueChildrenSchema, data, "IssueChildren").issue
    },
    async relations(id, request, signal) {
      const variables: Record<string, ConnectorJson> = {
        id,
        first: request.first,
        ...(request.outgoingAfter === undefined ? {} : { outgoingAfter: request.outgoingAfter }),
        ...(request.incomingAfter === undefined ? {} : { incomingAfter: request.incomingAfter }),
      }
      const data = await api.call(
        { name: "IssueRelations", query: ISSUE_RELATIONS_QUERY, variables },
        signal,
      )
      return parsed(IssueRelationsSchema, data, "IssueRelations").issue
    },
    async history(id, request, signal) {
      const data = await api.call(
        {
          name: "IssueHistory",
          query: ISSUE_HISTORY_QUERY,
          variables: { id, ...pageVariables(request) },
        },
        signal,
      )
      return parsed(IssueHistorySchema, data, "IssueHistory").issue
    },
    async attachments(id, request, signal) {
      const data = await api.call(
        {
          name: "IssueAttachments",
          query: ISSUE_ATTACHMENTS_QUERY,
          variables: { id, ...pageVariables(request) },
        },
        signal,
      )
      return parsed(IssueAttachmentsSchema, data, "IssueAttachments").issue
    },
    async issueCreate(input, signal) {
      const data = await api.call(
        { name: "IssueCreate", query: ISSUE_CREATE_MUTATION, variables: { input } },
        signal,
      )
      const payload = parsed(IssueCreateAnswerSchema, data, "IssueCreate").issueCreate
      return resultOf(payload.success, payload.issue, "create the issue")
    },
    async issueUpdate(id, input, signal) {
      const data = await api.call(
        {
          name: "IssueUpdate",
          query: ISSUE_UPDATE_MUTATION,
          variables: { id, input },
        },
        signal,
      )
      const payload = parsed(IssueUpdateAnswerSchema, data, "IssueUpdate").issueUpdate
      return resultOf(payload.success, payload.issue, "change the issue")
    },
    async archiveIssue(id, signal) {
      const data = await api.call(
        { name: "IssueArchive", query: ISSUE_ARCHIVE_MUTATION, variables: { id } },
        signal,
      )
      const payload = parsed(IssueArchiveAnswerSchema, data, "IssueArchive").issueArchive
      return resultOf(payload.success, payload.entity, "archive the issue")
    },
    async deleteIssue(id, signal) {
      const data = await api.call(
        { name: "IssueDelete", query: ISSUE_DELETE_MUTATION, variables: { id } },
        signal,
      )
      const payload = parsed(IssueDeleteAnswerSchema, data, "IssueDelete").issueDelete
      return resultOf(payload.success, payload.entity, "delete the issue")
    },
    async createComment(input, signal) {
      const data = await api.call(
        { name: "CommentCreate", query: COMMENT_CREATE_MUTATION, variables: { input } },
        signal,
      )
      const payload = parsed(CommentCreateAnswerSchema, data, "CommentCreate").commentCreate
      return resultOf(payload.success, payload.comment, "add the comment")
    },
    async labelCreate(input, signal) {
      const data = await api.call(
        { name: "IssueLabelCreate", query: LABEL_CREATE_MUTATION, variables: { input } },
        signal,
      )
      const payload = parsed(LabelCreateAnswerSchema, data, "IssueLabelCreate").issueLabelCreate
      return resultOf(payload.success, payload.issueLabel, "create the label")
    },
    async projectCreate(input, signal) {
      const data = await api.call(
        { name: "ProjectCreate", query: PROJECT_CREATE_MUTATION, variables: { input } },
        signal,
      )
      const payload = parsed(ProjectCreateAnswerSchema, data, "ProjectCreate").projectCreate
      return resultOf(payload.success, payload.project, "create the project")
    },
    async projectUpdate(id, input, signal) {
      const data = await api.call(
        {
          name: "ProjectUpdate",
          query: PROJECT_UPDATE_MUTATION,
          variables: { id, input },
        },
        signal,
      )
      const payload = parsed(ProjectUpdateAnswerSchema, data, "ProjectUpdate").projectUpdate
      return resultOf(payload.success, payload.project, "change the project")
    },
    async deleteProject(id, signal) {
      const data = await api.call(
        { name: "ProjectDelete", query: PROJECT_DELETE_MUTATION, variables: { id } },
        signal,
      )
      const payload = parsed(ProjectDeleteAnswerSchema, data, "ProjectDelete").projectDelete
      return resultOf(payload.success, payload.entity, "move the project to the trash")
    },
    async documentCreate(input, signal) {
      const data = await api.call(
        { name: "DocumentCreate", query: DOCUMENT_CREATE_MUTATION, variables: { input } },
        signal,
      )
      const payload = parsed(DocumentCreateAnswerSchema, data, "DocumentCreate").documentCreate
      return resultOf(payload.success, payload.document, "create the document")
    },
    async documentUpdate(id, input, signal) {
      const data = await api.call(
        {
          name: "DocumentUpdate",
          query: DOCUMENT_UPDATE_MUTATION,
          variables: { id, input },
        },
        signal,
      )
      const payload = parsed(DocumentUpdateAnswerSchema, data, "DocumentUpdate").documentUpdate
      return resultOf(payload.success, payload.document, "change the document")
    },
    async deleteDocument(id, signal) {
      const data = await api.call(
        { name: "DocumentDelete", query: DOCUMENT_DELETE_MUTATION, variables: { id } },
        signal,
      )
      const payload = parsed(DocumentDeleteAnswerSchema, data, "DocumentDelete").documentDelete
      return resultOf(payload.success, payload.entity, "move the document to the trash")
    },
    async notifications(request, signal) {
      const variables: Record<string, ConnectorJson> = {
        first: request.first,
        ...(request.createdAt === undefined
          ? {}
          : { filter: { createdAt: { gte: request.createdAt } } }),
        ...(request.after === undefined ? {} : { after: request.after }),
      }
      const data = await api.call(
        { name: "Notifications", query: NOTIFICATIONS_QUERY, variables },
        signal,
      )
      return parsed(NotificationsAnswerSchema, data, "Notifications").notifications
    },
  }
}
