import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

export interface FakeOrganization {
  readonly id: string
  readonly name: string
  readonly urlKey: string
}

export interface FakeUser {
  readonly id: string
  name: string
  email: string
  displayName: string
  active: boolean
  isAssignable: boolean
  isMentionable: boolean
  guest: boolean
  url: string
}

export interface FakeTeam {
  readonly id: string
  readonly key: string
  name: string
  description: string
  visibility: string
  archivedAt: string | null
  readonly memberIds: string[]
}

export interface FakeState {
  readonly id: string
  name: string
  type: string
  position: number
  readonly teamId: string
  archivedAt: string | null
}

export interface FakeLabel {
  readonly id: string
  name: string
  color: string
  description: string | null
  readonly teamId: string | null
  readonly parentId: string | null
  isGroup: boolean
  archivedAt: string | null
}

export interface FakeCycle {
  readonly id: string
  name: string | null
  number: number
  description: string | null
  startsAt: string
  endsAt: string
  isActive: boolean
  isFuture: boolean
  isPast: boolean
  isNext: boolean
  isPrevious: boolean
  progress: number
  readonly teamId: string
  archivedAt: string | null
}

export interface FakeProjectStatus {
  readonly id: string
  readonly name: string
  readonly type: string
}

export interface FakeProject {
  readonly id: string
  name: string
  slugId: string
  description: string
  content: string | null
  status: FakeProjectStatus
  leadId: string | null
  startDate: string | null
  targetDate: string | null
  priority: number
  progress: number
  url: string
  archivedAt: string | null
  trashed: boolean
  createdAt: string
  updatedAt: string
  readonly teamIds: string[]
}

export interface FakeDocument {
  readonly id: string
  title: string
  content: string | null
  url: string
  slugId: string
  teamId: string | null
  projectId: string | null
  issueId: string | null
  parentDocumentId: string | null
  personalUserId: string | null
  isWorkspaceLevel: boolean
  archivedAt: string | null
  trashed: boolean
  createdAt: string
  updatedAt: string
  readonly creatorId: string | null
  updatedById: string | null
}

export interface FakeIssue {
  readonly id: string
  readonly identifier: string
  title: string
  description: string | null
  readonly teamId: string
  stateId: string
  assigneeId: string | null
  priority: number
  estimate: number | null
  dueDate: string | null
  projectId: string | null
  cycleId: string | null
  parentId: string | null
  labelIds: string[]
  createdAt: string
  updatedAt: string
  archivedAt: string | null
  trashed: boolean
  url: string
  readonly creatorId: string | null
}

export interface FakeComment {
  readonly id: string
  readonly issueId: string
  body: string
  createdAt: string
  updatedAt: string
  readonly userId: string | null
  readonly parentId: string | null
  resolvedAt: string | null
  url: string
}

export interface FakeRelation {
  readonly id: string
  readonly issueId: string
  readonly relatedIssueId: string
  type: string
  readonly createdAt: string
}

export interface FakeHistory {
  readonly id: string
  readonly issueId: string
  readonly actorId: string | null
  readonly createdAt: string
  fromTitle: string | null
  toTitle: string | null
  fromStateId: string | null
  toStateId: string | null
  fromAssigneeId: string | null
  toAssigneeId: string | null
  fromPriority: number | null
  toPriority: number | null
  fromEstimate: number | null
  toEstimate: number | null
  fromProjectId: string | null
  toProjectId: string | null
  fromCycleId: string | null
  toCycleId: string | null
  fromParentId: string | null
  toParentId: string | null
  addedLabelIds: string[]
  removedLabelIds: string[]
  updatedDescription: boolean | null
  archived: boolean | null
  trashed: boolean | null
}

export interface FakeAttachment {
  readonly id: string
  readonly issueId: string
  title: string
  subtitle: string | null
  url: string
  sourceType: string | null
  readonly createdAt: string
  readonly creatorId: string | null
}

export interface FakeNotification {
  readonly id: string
  readonly type: string
  readonly category: string
  readonly createdAt: string
  readonly updatedAt: string
  readAt: string | null
  readonly actorId: string | null
  readonly issueId: string | null
  readonly commentId: string | null
}

export interface SeenRequest {
  readonly operationName: string
  readonly query: string
  readonly variables: Record<string, unknown>
  readonly headers: Record<string, string | string[] | undefined>
  readonly body: Buffer
}

export interface Injected {
  readonly status: number
  readonly headers?: Readonly<Record<string, string>>
  readonly errors?: readonly unknown[]
  readonly data?: unknown
  readonly body?: string
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const isUuid = (value: unknown): value is string =>
  typeof value === "string" && UUID_PATTERN.test(value)

const DEFAULT_LABEL_COLOR = "#BBBBBB"

class GraphqlRefusal extends Error {
  readonly status: number
  readonly code: string
  readonly type: string
  constructor(message: string, code: string, type: string, status = 200) {
    super(message)
    this.code = code
    this.type = type
    this.status = status
  }
}

export const ORG: FakeOrganization = { id: "org-acme", name: "Acme", urlKey: "acme" }

export const ANN: FakeUser = {
  id: "user-ann",
  name: "Ann",
  email: "ann@example.com",
  displayName: "ann",
  active: true,
  isAssignable: true,
  isMentionable: true,
  guest: false,
  url: "https://linear.app/acme/profiles/ann",
}

export const BOB: FakeUser = {
  id: "user-bob",
  name: "Bob",
  email: "bob@example.com",
  displayName: "bob",
  active: true,
  isAssignable: true,
  isMentionable: true,
  guest: false,
  url: "https://linear.app/acme/profiles/bob",
}

export const ENG: FakeTeam = {
  id: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
  key: "ENG",
  name: "Engineering",
  description: "Product engineering",
  visibility: "private",
  archivedAt: null,
  memberIds: [ANN.id, BOB.id],
}

export const OPS: FakeTeam = {
  id: "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e",
  key: "OPS",
  name: "Operations",
  description: "Workspace operations",
  visibility: "public",
  archivedAt: null,
  memberIds: [BOB.id],
}

export const ANN_KEY = `lin_api_${"a".repeat(40)}`
export const BOB_KEY = `lin_api_${"b".repeat(40)}`

type RecordValue = Record<string, unknown>

const isRecord = (value: unknown): value is RecordValue =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const stringOf = (value: unknown, fallback = ""): string =>
  typeof value === "string" ? value : fallback

const numberOrNull = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const booleanOf = (value: unknown): boolean => value === true

const priorityLabel = (priority: number): string => {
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

const slug = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "untitled"

const pageOf = <T>(
  items: readonly T[],
  first: number | undefined,
  after: string | undefined,
): { nodes: readonly T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } => {
  const size = first === undefined || first < 1 ? 50 : first
  const cursor = after === undefined ? -1 : Number(after)
  const at = Number.isSafeInteger(cursor) && cursor >= -1 ? cursor + 1 : 0
  const nodes = items.slice(at, at + size)
  const end = at + nodes.length
  return {
    nodes,
    pageInfo: {
      hasNextPage: end < items.length,
      endCursor: nodes.length === 0 ? null : String(end - 1),
    },
  }
}

const comparatorOf = (filter: unknown): RecordValue => (isRecord(filter) ? filter : {})

const matchId = (value: string | null, filter: unknown): boolean => {
  if (!isRecord(filter)) return true
  if (filter.null === true) return value === null
  if (filter.null === false) return value !== null
  const id = isRecord(filter.id) ? filter.id : filter
  if (typeof id.eq === "string") return value === id.eq
  if (typeof id.neq === "string") return value !== id.neq
  if (Array.isArray(id.in)) return value !== null && id.in.includes(value)
  if (Array.isArray(id.nin)) return value === null || !id.nin.includes(value)
  return true
}

const matchString = (value: string | null, filter: unknown, ignoreCase = false): boolean => {
  if (!isRecord(filter)) return true
  if (filter.null === true) return value === null
  if (filter.null === false) return value !== null
  const actual = value ?? ""
  const eq = ignoreCase ? filter.eqIgnoreCase : filter.eq
  if (typeof eq === "string") {
    return ignoreCase ? actual.toLowerCase() === eq.toLowerCase() : actual === eq
  }
  const contains = ignoreCase ? filter.containsIgnoreCase : filter.contains
  if (typeof contains === "string") {
    return ignoreCase
      ? actual.toLowerCase().includes(contains.toLowerCase())
      : actual.includes(contains)
  }
  return true
}

const matchNumber = (value: number | null, filter: unknown): boolean => {
  if (!isRecord(filter)) return true
  if (typeof filter.eq === "number") return value === filter.eq
  if (typeof filter.neq === "number") return value !== filter.neq
  if (typeof filter.lte === "number" && (value === null || value > filter.lte)) return false
  if (typeof filter.gte === "number" && (value === null || value < filter.gte)) return false
  return true
}

const matchDate = (value: string | null, filter: unknown): boolean => {
  if (!isRecord(filter)) return true
  if (typeof filter.gte === "string" && (value === null || value < filter.gte)) return false
  if (typeof filter.lte === "string" && (value === null || value > filter.lte)) return false
  if (typeof filter.gt === "string" && (value === null || value <= filter.gt)) return false
  if (typeof filter.lt === "string" && (value === null || value >= filter.lt)) return false
  return true
}

const matchBoolean = (value: boolean, filter: unknown): boolean => {
  if (!isRecord(filter)) return true
  if (typeof filter.eq === "boolean") return value === filter.eq
  return true
}

const matchCollectionId = (values: readonly string[], filter: unknown): boolean => {
  if (!isRecord(filter)) return true
  const id = isRecord(filter.id) ? filter.id : filter
  if (typeof id.eq === "string") return values.includes(id.eq)
  if (Array.isArray(id.in))
    return id.in.some((entry) => typeof entry === "string" && values.includes(entry))
  return true
}

export function createFakeLinear() {
  let tick = Date.parse("2026-12-01T00:00:00.000Z")
  const now = () => {
    tick += 1000
    return new Date(tick).toISOString()
  }

  const organization = { ...ORG }
  const users = new Map<string, FakeUser>([
    [ANN.id, { ...ANN }],
    [BOB.id, { ...BOB }],
  ])
  const teams = new Map<string, FakeTeam>([
    [ENG.id, { ...ENG, memberIds: [...ENG.memberIds] }],
    [OPS.id, { ...OPS, memberIds: [...OPS.memberIds] }],
  ])
  const states = new Map<string, FakeState>()
  const labels = new Map<string, FakeLabel>()
  const cycles = new Map<string, FakeCycle>()
  const projects = new Map<string, FakeProject>()
  const documents = new Map<string, FakeDocument>()
  const issues = new Map<string, FakeIssue>()
  const comments = new Map<string, FakeComment>()
  const relations = new Map<string, FakeRelation>()
  const history = new Map<string, FakeHistory>()
  const attachments = new Map<string, FakeAttachment>()
  const notifications = new Map<string, FakeNotification>()
  const keys = new Map<string, string>([
    [ANN_KEY, ANN.id],
    [BOB_KEY, BOB.id],
  ])
  const seen: SeenRequest[] = []
  const failures = new Map<string, Injected>()
  const rawResponses = new Map<string, Injected>()
  let nextId = 100
  const newId = (prefix: string) => {
    nextId += 1
    return `${prefix}-${nextId}`
  }

  const addState = (id: string, name: string, type: string, position: number, teamId: string) => {
    states.set(id, { id, name, type, position, teamId, archivedAt: null })
  }
  addState("state-eng-backlog", "Backlog", "backlog", 0, ENG.id)
  addState("state-eng-todo", "Todo", "unstarted", 1, ENG.id)
  addState("state-eng-progress", "In Progress", "started", 2, ENG.id)
  addState("state-eng-done", "Done", "completed", 3, ENG.id)
  addState("state-eng-canceled", "Canceled", "canceled", 4, ENG.id)
  addState("state-ops-backlog", "Backlog", "backlog", 0, OPS.id)
  addState("state-ops-done", "Done", "completed", 1, OPS.id)

  const addLabel = (id: string, name: string, color: string, teamId: string | null) => {
    labels.set(id, {
      id,
      name,
      color,
      description: null,
      teamId,
      parentId: null,
      isGroup: false,
      archivedAt: null,
    })
  }
  addLabel("label-bug", "Bug", "#DC2626", ENG.id)
  addLabel("label-feature", "Feature", "#2563EB", ENG.id)
  addLabel("label-ops", "Ops", "#16A34A", OPS.id)

  cycles.set("cycle-eng-6", {
    id: "cycle-eng-6",
    name: "Cycle 6",
    number: 6,
    description: "December work",
    startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2026-12-15T00:00:00.000Z",
    isActive: true,
    isFuture: false,
    isPast: false,
    isNext: false,
    isPrevious: false,
    progress: 0.5,
    teamId: ENG.id,
    archivedAt: null,
  })
  cycles.set("cycle-eng-7", {
    id: "cycle-eng-7",
    name: "Cycle 7",
    number: 7,
    description: null,
    startsAt: "2026-12-15T00:00:00.000Z",
    endsAt: "2026-12-29T00:00:00.000Z",
    isActive: false,
    isFuture: true,
    isPast: false,
    isNext: true,
    isPrevious: false,
    progress: 0,
    teamId: ENG.id,
    archivedAt: null,
  })

  projects.set("project-linear", {
    id: "project-linear",
    name: "Linear connector",
    slugId: "linear-connector",
    description: "Connector work",
    content: "# Linear connector\n\nDesign and build the Linear connector.",
    status: { id: "status-started", name: "In Progress", type: "started" },
    leadId: BOB.id,
    startDate: "2026-12-01",
    targetDate: "2026-12-31",
    priority: 2,
    progress: 0.25,
    url: "https://linear.app/acme/project/linear-connector",
    archivedAt: null,
    trashed: false,
    createdAt: "2026-11-20T10:00:00.000Z",
    updatedAt: "2026-12-05T10:00:00.000Z",
    teamIds: [ENG.id],
  })

  documents.set("document-design", {
    id: "document-design",
    title: "Design notes",
    content: "# Design notes\n\nUse the public contract.",
    url: "https://linear.app/acme/document/design-notes-document-design",
    slugId: "design-notes-document-design",
    teamId: null,
    projectId: "project-linear",
    issueId: null,
    parentDocumentId: null,
    personalUserId: null,
    isWorkspaceLevel: false,
    archivedAt: null,
    trashed: false,
    createdAt: "2026-11-21T10:00:00.000Z",
    updatedAt: "2026-12-04T10:00:00.000Z",
    creatorId: ANN.id,
    updatedById: ANN.id,
  })
  documents.set("document-team", {
    id: "document-team",
    title: "Team guide",
    content: "# Team guide\n\nHow the team works.",
    url: "https://linear.app/acme/document/team-guide-document-team",
    slugId: "team-guide-document-team",
    teamId: ENG.id,
    projectId: null,
    issueId: null,
    parentDocumentId: null,
    personalUserId: null,
    isWorkspaceLevel: false,
    archivedAt: null,
    trashed: false,
    createdAt: "2026-11-22T10:00:00.000Z",
    updatedAt: "2026-12-03T10:00:00.000Z",
    creatorId: BOB.id,
    updatedById: BOB.id,
  })
  documents.set("document-personal", {
    id: "document-personal",
    title: "My notes",
    content: "# My notes\n\nPrivate.",
    url: "https://linear.app/acme/document/my-notes-document-personal",
    slugId: "my-notes-document-personal",
    teamId: null,
    projectId: null,
    issueId: null,
    parentDocumentId: null,
    personalUserId: ANN.id,
    isWorkspaceLevel: false,
    archivedAt: null,
    trashed: false,
    createdAt: "2026-11-23T10:00:00.000Z",
    updatedAt: "2026-12-02T10:00:00.000Z",
    creatorId: ANN.id,
    updatedById: ANN.id,
  })

  const addIssue = (input: FakeIssue) => {
    issues.set(input.id, input)
  }
  addIssue({
    id: "issue-1",
    identifier: "ENG-1",
    title: "Fix login",
    description: "The login form fails when the email has spaces.",
    teamId: ENG.id,
    stateId: "state-eng-todo",
    assigneeId: ANN.id,
    priority: 2,
    estimate: 3,
    dueDate: "2026-12-20",
    projectId: "project-linear",
    cycleId: "cycle-eng-6",
    parentId: null,
    labelIds: ["label-bug"],
    createdAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-05T10:00:00.000Z",
    archivedAt: null,
    trashed: false,
    url: "https://linear.app/acme/issue/ENG-1/fix-login",
    creatorId: BOB.id,
  })
  addIssue({
    id: "issue-2",
    identifier: "ENG-2",
    title: "Add dashboard",
    description: "Show open issues on the home page.",
    teamId: ENG.id,
    stateId: "state-eng-progress",
    assigneeId: BOB.id,
    priority: 3,
    estimate: 5,
    dueDate: null,
    projectId: "project-linear",
    cycleId: "cycle-eng-6",
    parentId: null,
    labelIds: ["label-feature"],
    createdAt: "2026-12-02T11:00:00.000Z",
    updatedAt: "2026-12-06T10:00:00.000Z",
    archivedAt: null,
    trashed: false,
    url: "https://linear.app/acme/issue/ENG-2/add-dashboard",
    creatorId: ANN.id,
  })
  addIssue({
    id: "issue-3",
    identifier: "ENG-3",
    title: "Write the tests",
    description: null,
    teamId: ENG.id,
    stateId: "state-eng-backlog",
    assigneeId: null,
    priority: 0,
    estimate: null,
    dueDate: null,
    projectId: null,
    cycleId: null,
    parentId: "issue-1",
    labelIds: [],
    createdAt: "2026-12-03T10:00:00.000Z",
    updatedAt: "2026-12-07T10:00:00.000Z",
    archivedAt: null,
    trashed: false,
    url: "https://linear.app/acme/issue/ENG-3/write-the-tests",
    creatorId: ANN.id,
  })
  addIssue({
    id: "issue-4",
    identifier: "ENG-4",
    title: "Old bug",
    description: "This issue is archived.",
    teamId: ENG.id,
    stateId: "state-eng-done",
    assigneeId: null,
    priority: 4,
    estimate: 1,
    dueDate: null,
    projectId: null,
    cycleId: null,
    parentId: null,
    labelIds: [],
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-02T10:00:00.000Z",
    archivedAt: "2026-11-03T10:00:00.000Z",
    trashed: false,
    url: "https://linear.app/acme/issue/ENG-4/old-bug",
    creatorId: BOB.id,
  })
  addIssue({
    id: "issue-ops",
    identifier: "OPS-1",
    title: "Rotate keys",
    description: "Rotate the workspace API keys.",
    teamId: OPS.id,
    stateId: "state-ops-backlog",
    assigneeId: BOB.id,
    priority: 1,
    estimate: 2,
    dueDate: null,
    projectId: null,
    cycleId: null,
    parentId: null,
    labelIds: ["label-ops"],
    createdAt: "2026-12-04T10:00:00.000Z",
    updatedAt: "2026-12-08T10:00:00.000Z",
    archivedAt: null,
    trashed: false,
    url: "https://linear.app/acme/issue/OPS-1/rotate-keys",
    creatorId: BOB.id,
  })

  comments.set("comment-1", {
    id: "comment-1",
    issueId: "issue-1",
    body: "I can reproduce it with a trailing space.",
    createdAt: "2026-12-03T12:00:00.000Z",
    updatedAt: "2026-12-03T12:00:00.000Z",
    userId: BOB.id,
    parentId: null,
    resolvedAt: null,
    url: "https://linear.app/acme/issue/ENG-1/fix-login#comment-comment-1",
  })
  comments.set("comment-2", {
    id: "comment-2",
    issueId: "issue-1",
    body: "Thanks, I will check.",
    createdAt: "2026-12-04T12:00:00.000Z",
    updatedAt: "2026-12-04T12:00:00.000Z",
    userId: ANN.id,
    parentId: null,
    resolvedAt: null,
    url: "https://linear.app/acme/issue/ENG-1/fix-login#comment-comment-2",
  })

  relations.set("relation-1", {
    id: "relation-1",
    issueId: "issue-1",
    relatedIssueId: "issue-2",
    type: "blocks",
    createdAt: "2026-12-04T10:00:00.000Z",
  })
  relations.set("relation-2", {
    id: "relation-2",
    issueId: "issue-3",
    relatedIssueId: "issue-1",
    type: "related",
    createdAt: "2026-12-04T11:00:00.000Z",
  })

  history.set("history-1", {
    id: "history-1",
    issueId: "issue-1",
    actorId: BOB.id,
    createdAt: "2026-12-04T10:00:00.000Z",
    fromTitle: null,
    toTitle: null,
    fromStateId: "state-eng-backlog",
    toStateId: "state-eng-todo",
    fromAssigneeId: null,
    toAssigneeId: ANN.id,
    fromPriority: 0,
    toPriority: 2,
    fromEstimate: null,
    toEstimate: 3,
    fromProjectId: null,
    toProjectId: "project-linear",
    fromCycleId: null,
    toCycleId: "cycle-eng-6",
    fromParentId: null,
    toParentId: null,
    addedLabelIds: ["label-bug"],
    removedLabelIds: [],
    updatedDescription: true,
    archived: null,
    trashed: null,
  })

  attachments.set("attachment-1", {
    id: "attachment-1",
    issueId: "issue-1",
    title: "Error screenshot",
    subtitle: "PNG",
    url: "https://linear.app/acme/attachment/error-screenshot",
    sourceType: "linear",
    createdAt: "2026-12-03T10:00:00.000Z",
    creatorId: BOB.id,
  })

  const userRef = (user: FakeUser | undefined) =>
    user === undefined ? null : { id: user.id, name: user.name }
  const teamRef = (team: FakeTeam) => ({
    id: team.id,
    key: team.key,
    name: team.name,
    visibility: team.visibility,
    archivedAt: team.archivedAt,
  })
  const stateRef = (state: FakeState) => ({ id: state.id, name: state.name, type: state.type })
  const labelRef = (label: FakeLabel) => ({ id: label.id, name: label.name })
  const cycleRef = (cycle: FakeCycle) => ({ id: cycle.id, name: cycle.name, number: cycle.number })
  const projectFacts = (project: FakeProject) => ({
    id: project.id,
    name: project.name,
    slugId: project.slugId,
    description: project.description,
    content: project.content,
    status: project.status,
    lead: userRef(project.leadId === null ? undefined : users.get(project.leadId)),
    startDate: project.startDate,
    targetDate: project.targetDate,
    priority: project.priority,
    priorityLabel: priorityLabel(project.priority),
    progress: project.progress,
    url: project.url,
    archivedAt: project.archivedAt,
    trashed: project.trashed,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    teams: {
      nodes: project.teamIds.flatMap((id) => {
        const team = teams.get(id)
        return team === undefined ? [] : [teamRef(team)]
      }),
    },
  })
  const issueRef = (issue: FakeIssue) => {
    const team = teams.get(issue.teamId)
    const state = states.get(issue.stateId)
    return {
      id: issue.id,
      identifier: issue.identifier,
      title: issue.title,
      url: issue.url,
      state: state === undefined ? null : stateRef(state),
      team: team === undefined ? null : teamRef(team),
    }
  }
  const issueFacts = (issue: FakeIssue) => {
    const state = states.get(issue.stateId)
    const project = issue.projectId === null ? undefined : projects.get(issue.projectId)
    const cycle = issue.cycleId === null ? undefined : cycles.get(issue.cycleId)
    const parent = issue.parentId === null ? undefined : issues.get(issue.parentId)
    const team = teams.get(issue.teamId)
    const creator = issue.creatorId === null ? undefined : users.get(issue.creatorId)
    return {
      id: issue.id,
      identifier: issue.identifier,
      title: issue.title,
      description: issue.description,
      state: state === undefined ? null : stateRef(state),
      assignee: userRef(issue.assigneeId === null ? undefined : users.get(issue.assigneeId)),
      priority: issue.priority,
      priorityLabel: priorityLabel(issue.priority),
      estimate: issue.estimate,
      dueDate: issue.dueDate,
      project: project === undefined ? null : projectFacts(project),
      cycle: cycle === undefined ? null : cycleRef(cycle),
      parent: parent === undefined ? null : issueRef(parent),
      team: team === undefined ? null : teamRef(team),
      labels: {
        nodes: issue.labelIds.flatMap((id) => {
          const label = labels.get(id)
          return label === undefined ? [] : [labelRef(label)]
        }),
      },
      url: issue.url,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
      archivedAt: issue.archivedAt,
      trashed: issue.trashed,
      creator: userRef(creator),
    }
  }
  const commentRef = (comment: FakeComment) => ({
    id: comment.id,
    body: comment.body,
    url: comment.url,
  })
  const commentFacts = (comment: FakeComment) => ({
    id: comment.id,
    body: comment.body,
    url: comment.url,
    createdAt: comment.createdAt,
    updatedAt: comment.updatedAt,
    parentId: comment.parentId,
    resolvedAt: comment.resolvedAt,
    user: userRef(comment.userId === null ? undefined : users.get(comment.userId)),
  })
  const documentRef = (document: FakeDocument) => ({ id: document.id, title: document.title })
  const documentFacts = (document: FakeDocument) => {
    const team = document.teamId === null ? undefined : teams.get(document.teamId)
    const project = document.projectId === null ? undefined : projects.get(document.projectId)
    const issue = document.issueId === null ? undefined : issues.get(document.issueId)
    const parent =
      document.parentDocumentId === null ? undefined : documents.get(document.parentDocumentId)
    const personal =
      document.personalUserId === null ? undefined : users.get(document.personalUserId)
    const creator = document.creatorId === null ? undefined : users.get(document.creatorId)
    const updatedBy = document.updatedById === null ? undefined : users.get(document.updatedById)
    return {
      id: document.id,
      title: document.title,
      content: document.content,
      url: document.url,
      slugId: document.slugId,
      team: team === undefined ? null : teamRef(team),
      project: project === undefined ? null : projectFacts(project),
      issue: issue === undefined ? null : issueRef(issue),
      parentDocument: parent === undefined ? null : documentRef(parent),
      personalUser: userRef(personal),
      isWorkspaceLevel: document.isWorkspaceLevel,
      archivedAt: document.archivedAt,
      trashed: document.trashed,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
      creator: userRef(creator),
      updatedBy: userRef(updatedBy),
    }
  }
  const historyFacts = (entry: FakeHistory) => ({
    id: entry.id,
    createdAt: entry.createdAt,
    actor: userRef(entry.actorId === null ? undefined : users.get(entry.actorId)),
    updatedDescription: entry.updatedDescription,
    fromTitle: entry.fromTitle,
    toTitle: entry.toTitle,
    fromState:
      entry.fromStateId === null
        ? null
        : (() => {
            const state = states.get(entry.fromStateId)
            return state === undefined ? null : stateRef(state)
          })(),
    toState:
      entry.toStateId === null
        ? null
        : (() => {
            const state = states.get(entry.toStateId)
            return state === undefined ? null : stateRef(state)
          })(),
    fromAssignee: userRef(
      entry.fromAssigneeId === null ? undefined : users.get(entry.fromAssigneeId),
    ),
    toAssignee: userRef(entry.toAssigneeId === null ? undefined : users.get(entry.toAssigneeId)),
    fromPriority: entry.fromPriority,
    toPriority: entry.toPriority,
    fromEstimate: entry.fromEstimate,
    toEstimate: entry.toEstimate,
    fromProject:
      entry.fromProjectId === null
        ? null
        : (() => {
            const project = projects.get(entry.fromProjectId)
            return project === undefined ? null : projectFacts(project)
          })(),
    toProject:
      entry.toProjectId === null
        ? null
        : (() => {
            const project = projects.get(entry.toProjectId)
            return project === undefined ? null : projectFacts(project)
          })(),
    fromCycle:
      entry.fromCycleId === null
        ? null
        : (() => {
            const cycle = cycles.get(entry.fromCycleId)
            return cycle === undefined ? null : cycleRef(cycle)
          })(),
    toCycle:
      entry.toCycleId === null
        ? null
        : (() => {
            const cycle = cycles.get(entry.toCycleId)
            return cycle === undefined ? null : cycleRef(cycle)
          })(),
    fromParent:
      entry.fromParentId === null
        ? null
        : (() => {
            const issue = issues.get(entry.fromParentId)
            return issue === undefined ? null : issueRef(issue)
          })(),
    toParent:
      entry.toParentId === null
        ? null
        : (() => {
            const issue = issues.get(entry.toParentId)
            return issue === undefined ? null : issueRef(issue)
          })(),
    addedLabels: entry.addedLabelIds.flatMap((id) => {
      const label = labels.get(id)
      return label === undefined ? [] : [labelRef(label)]
    }),
    removedLabels: entry.removedLabelIds.flatMap((id) => {
      const label = labels.get(id)
      return label === undefined ? [] : [labelRef(label)]
    }),
    archived: entry.archived,
    trashed: entry.trashed,
  })
  const attachmentFacts = (attachment: FakeAttachment) => ({
    id: attachment.id,
    title: attachment.title,
    subtitle: attachment.subtitle,
    url: attachment.url,
    sourceType: attachment.sourceType,
    createdAt: attachment.createdAt,
    creator: userRef(attachment.creatorId === null ? undefined : users.get(attachment.creatorId)),
  })
  const notificationFacts = (notification: FakeNotification) => ({
    id: notification.id,
    type: notification.type,
    category: notification.category,
    createdAt: notification.createdAt,
    updatedAt: notification.updatedAt,
    readAt: notification.readAt,
    actor: userRef(notification.actorId === null ? undefined : users.get(notification.actorId)),
    issue:
      notification.issueId === null
        ? null
        : (() => {
            const issue = issues.get(notification.issueId)
            return issue === undefined ? null : issueFacts(issue)
          })(),
    comment:
      notification.commentId === null
        ? null
        : (() => {
            const comment = comments.get(notification.commentId)
            return comment === undefined ? null : commentRef(comment)
          })(),
  })
  const cycleFacts = (cycle: FakeCycle) => {
    const team = teams.get(cycle.teamId)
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
      archivedAt: cycle.archivedAt,
      team: team === undefined ? null : teamRef(team),
    }
  }
  const labelFacts = (label: FakeLabel) => {
    const team = label.teamId === null ? undefined : teams.get(label.teamId)
    const parent = label.parentId === null ? undefined : labels.get(label.parentId)
    return {
      id: label.id,
      name: label.name,
      color: label.color,
      description: label.description,
      team: team === undefined ? null : teamRef(team),
      parent: parent === undefined ? null : labelRef(parent),
      isGroup: label.isGroup,
      archivedAt: label.archivedAt,
    }
  }
  const stateFacts = (state: FakeState) => {
    const team = teams.get(state.teamId)
    return {
      id: state.id,
      name: state.name,
      type: state.type,
      position: state.position,
      team: team === undefined ? null : teamRef(team),
      archivedAt: state.archivedAt,
    }
  }
  const teamFacts = (team: FakeTeam) => ({
    id: team.id,
    key: team.key,
    name: team.name,
    description: team.description,
    visibility: team.visibility,
    archivedAt: team.archivedAt,
  })

  const findIssue = (idOrIdentifier: string): FakeIssue | undefined =>
    issues.get(idOrIdentifier) ??
    [...issues.values()].find((issue) => issue.identifier === idOrIdentifier)

  const findProject = (id: string): FakeProject | undefined =>
    projects.get(id) ?? [...projects.values()].find((project) => project.slugId === id)
  const findDocument = (id: string): FakeDocument | undefined =>
    documents.get(id) ?? [...documents.values()].find((document) => document.slugId === id)

  const invalidTeamId = (): GraphqlRefusal =>
    new GraphqlRefusal("Argument Validation Error", "INVALID_INPUT", "invalid input")

  const requireTeamId = (value: unknown): string => {
    if (!isUuid(value)) throw invalidTeamId()
    return value
  }

  const teamById = (value: unknown): FakeTeam | undefined => teams.get(requireTeamId(value))

  const validateTeamIdComparator = (filter: unknown): void => {
    if (!isRecord(filter)) return
    const comparator = isRecord(filter.id) ? filter.id : filter
    if (Object.hasOwn(comparator, "eq")) requireTeamId(comparator.eq)
    if (Object.hasOwn(comparator, "neq")) requireTeamId(comparator.neq)
    if (Object.hasOwn(comparator, "in")) {
      if (!Array.isArray(comparator.in)) throw invalidTeamId()
      for (const value of comparator.in) requireTeamId(value)
    }
    if (Object.hasOwn(comparator, "nin")) {
      if (!Array.isArray(comparator.nin)) throw invalidTeamId()
      for (const value of comparator.nin) requireTeamId(value)
    }
  }

  const validateTeamsFilter = (filter: unknown): void => {
    if (!isRecord(filter)) return
    if (Array.isArray(filter.or)) for (const entry of filter.or) validateTeamsFilter(entry)
    if (Array.isArray(filter.and)) for (const entry of filter.and) validateTeamsFilter(entry)
    if (filter.id !== undefined) validateTeamIdComparator(filter.id)
  }

  const validateTeamFilter = (filter: unknown): void => {
    if (!isRecord(filter)) return
    if (Array.isArray(filter.or)) for (const entry of filter.or) validateTeamFilter(entry)
    if (Array.isArray(filter.and)) for (const entry of filter.and) validateTeamFilter(entry)
    if (filter.team !== undefined) validateTeamIdComparator(filter.team)
    if (filter.accessibleTeams !== undefined) {
      validateTeamIdComparator(filter.accessibleTeams)
    }
  }

  const validateTeamInputs = (input: RecordValue): void => {
    if (Object.hasOwn(input, "teamId")) requireTeamId(input.teamId)
    if (Object.hasOwn(input, "teamIds")) {
      if (!Array.isArray(input.teamIds)) throw invalidTeamId()
      for (const value of input.teamIds) requireTeamId(value)
    }
  }

  const issueMatches = (issue: FakeIssue, filter: unknown): boolean => {
    if (!isRecord(filter)) return true
    if (Array.isArray(filter.and) && !filter.and.every((entry) => issueMatches(issue, entry))) {
      return false
    }
    if (Array.isArray(filter.or) && filter.or.length > 0) {
      if (!filter.or.some((entry) => issueMatches(issue, entry))) return false
    }
    if (filter.team !== undefined && !matchId(issue.teamId, filter.team)) return false
    if (filter.assignee !== undefined && !matchId(issue.assigneeId, filter.assignee)) return false
    if (filter.state !== undefined && !matchId(issue.stateId, filter.state)) return false
    if (filter.project !== undefined && !matchId(issue.projectId, filter.project)) return false
    if (filter.cycle !== undefined && !matchId(issue.cycleId, filter.cycle)) return false
    if (filter.labels !== undefined && !matchCollectionId(issue.labelIds, filter.labels)) {
      return false
    }
    if (filter.priority !== undefined && !matchNumber(issue.priority, filter.priority)) return false
    if (filter.title !== undefined && !matchString(issue.title, filter.title, true)) return false
    if (filter.description !== undefined) {
      if (!matchString(issue.description, filter.description, true)) return false
    }
    if (filter.updatedAt !== undefined && !matchDate(issue.updatedAt, filter.updatedAt)) {
      return false
    }
    if (filter.createdAt !== undefined && !matchDate(issue.createdAt, filter.createdAt)) {
      return false
    }
    if (filter.archivedAt !== undefined && !matchDate(issue.archivedAt, filter.archivedAt)) {
      return false
    }
    return true
  }

  const userMatches = (user: FakeUser, filter: unknown): boolean => {
    if (!isRecord(filter)) return true
    if (Array.isArray(filter.and) && !filter.and.every((entry) => userMatches(user, entry))) {
      return false
    }
    if (Array.isArray(filter.or) && filter.or.length > 0) {
      if (!filter.or.some((entry) => userMatches(user, entry))) return false
    }
    if (filter.name !== undefined && !matchString(user.name, filter.name, true)) return false
    if (filter.displayName !== undefined) {
      if (!matchString(user.displayName, filter.displayName, true)) return false
    }
    if (filter.email !== undefined && !matchString(user.email, filter.email, true)) return false
    if (filter.active !== undefined && !matchBoolean(user.active, filter.active)) return false
    if (filter.id !== undefined && !matchId(user.id, filter.id)) return false
    return true
  }

  const labelMatches = (label: FakeLabel, filter: unknown): boolean => {
    if (!isRecord(filter)) return true
    if (filter.team !== undefined && !matchId(label.teamId, filter.team)) return false
    if (filter.name !== undefined && !matchString(label.name, filter.name, true)) return false
    if (filter.id !== undefined && !matchId(label.id, filter.id)) return false
    return true
  }

  const projectMatches = (project: FakeProject, filter: unknown): boolean => {
    if (!isRecord(filter)) return true
    if (filter.name !== undefined && !matchString(project.name, filter.name, true)) return false
    if (filter.accessibleTeams !== undefined) {
      const id = isRecord(filter.accessibleTeams) ? comparatorOf(filter.accessibleTeams.id) : {}
      if (typeof id.eq === "string" && !project.teamIds.includes(id.eq)) return false
    }
    return true
  }

  const documentMatches = (document: FakeDocument, filter: unknown): boolean => {
    if (!isRecord(filter)) return true
    if (filter.team !== undefined && !matchId(document.teamId, filter.team)) return false
    if (filter.project !== undefined && !matchId(document.projectId, filter.project)) return false
    if (filter.issue !== undefined && !matchId(document.issueId, filter.issue)) return false
    if (filter.title !== undefined && !matchString(document.title, filter.title, true)) return false
    if (filter.parentDocument !== undefined) {
      if (!matchId(document.parentDocumentId, filter.parentDocument)) return false
    }
    return true
  }

  const cycleMatches = (cycle: FakeCycle, filter: unknown): boolean => {
    if (!isRecord(filter)) return true
    if (filter.team !== undefined && !matchId(cycle.teamId, filter.team)) return false
    if (filter.isActive !== undefined && !matchBoolean(cycle.isActive, filter.isActive)) {
      return false
    }
    if (filter.isFuture !== undefined && !matchBoolean(cycle.isFuture, filter.isFuture)) {
      return false
    }
    if (filter.isPast !== undefined && !matchBoolean(cycle.isPast, filter.isPast)) return false
    if (filter.isNext !== undefined && !matchBoolean(cycle.isNext, filter.isNext)) return false
    if (filter.isPrevious !== undefined && !matchBoolean(cycle.isPrevious, filter.isPrevious)) {
      return false
    }
    return true
  }

  const teamMatches = (team: FakeTeam, filter: unknown): boolean => {
    if (!isRecord(filter)) return true
    if (Array.isArray(filter.or) && filter.or.length > 0) {
      if (!filter.or.some((entry) => teamMatches(team, entry))) return false
    }
    if (Array.isArray(filter.and) && !filter.and.every((entry) => teamMatches(team, entry))) {
      return false
    }
    if (filter.key !== undefined && !matchString(team.key, filter.key, true)) return false
    if (filter.id !== undefined && !matchId(team.id, filter.id)) return false
    if (filter.name !== undefined && !matchString(team.name, filter.name, true)) return false
    return true
  }

  const issuePriority = (input: RecordValue, current?: FakeIssue): number => {
    if (typeof input.priority === "number") return input.priority
    if (input.priority === "none") return 0
    return current?.priority ?? 0
  }

  const applyIssueUpdate = (issue: FakeIssue, input: RecordValue) => {
    if (typeof input.title === "string") issue.title = input.title
    if (typeof input.description === "string") issue.description = input.description
    if (Object.hasOwn(input, "description") && input.description === null) {
      issue.description = null
    }
    if (typeof input.stateId === "string") issue.stateId = input.stateId
    if (Object.hasOwn(input, "assigneeId")) {
      issue.assigneeId = typeof input.assigneeId === "string" ? input.assigneeId : null
    }
    if (Object.hasOwn(input, "priority")) issue.priority = issuePriority(input, issue)
    if (Object.hasOwn(input, "labelIds")) {
      issue.labelIds = Array.isArray(input.labelIds)
        ? input.labelIds.filter((entry): entry is string => typeof entry === "string")
        : []
    }
    if (Object.hasOwn(input, "estimate")) {
      issue.estimate = numberOrNull(input.estimate)
    }
    if (Object.hasOwn(input, "dueDate")) {
      issue.dueDate = typeof input.dueDate === "string" ? input.dueDate : null
    }
    if (Object.hasOwn(input, "projectId")) {
      issue.projectId = typeof input.projectId === "string" ? input.projectId : null
    }
    if (Object.hasOwn(input, "cycleId")) {
      issue.cycleId = typeof input.cycleId === "string" ? input.cycleId : null
    }
    if (Object.hasOwn(input, "parentId")) {
      issue.parentId = typeof input.parentId === "string" ? input.parentId : null
    }
    if (Object.hasOwn(input, "trashed") && input.trashed === true) issue.trashed = true
    issue.updatedAt = now()
  }

  const applyProjectUpdate = (project: FakeProject, input: RecordValue) => {
    if (typeof input.name === "string") project.name = input.name
    if (typeof input.description === "string") project.description = input.description
    if (typeof input.content === "string" && input.content !== "") project.content = input.content
    if (Object.hasOwn(input, "leadId")) {
      project.leadId = typeof input.leadId === "string" ? input.leadId : null
    }
    if (Object.hasOwn(input, "priority")) project.priority = issuePriority(input)
    if (Object.hasOwn(input, "startDate")) {
      project.startDate = typeof input.startDate === "string" ? input.startDate : null
    }
    if (Object.hasOwn(input, "targetDate")) {
      project.targetDate = typeof input.targetDate === "string" ? input.targetDate : null
    }
    if (Array.isArray(input.teamIds)) {
      project.teamIds.splice(
        0,
        project.teamIds.length,
        ...input.teamIds.filter((entry): entry is string => typeof entry === "string"),
      )
    }
    project.updatedAt = now()
  }

  const applyDocumentUpdate = (document: FakeDocument, input: RecordValue) => {
    if (typeof input.title === "string") document.title = input.title
    if (typeof input.content === "string" && input.content !== "") {
      document.content = input.content
    }
    document.updatedAt = now()
  }

  const createIssueFrom = (input: RecordValue, viewerId: string): FakeIssue => {
    const team = teamById(input.teamId)
    if (team === undefined)
      throw new GraphqlRefusal("Team not found", "INVALID_INPUT", "invalid input")
    const teamStates = [...states.values()]
      .filter((state) => state.teamId === team.id)
      .sort((a, b) => a.position - b.position)
    const stateId =
      typeof input.stateId === "string" ? input.stateId : (teamStates[0]?.id ?? "state-missing")
    const number =
      Math.max(
        0,
        ...[...issues.values()]
          .filter((issue) => issue.teamId === team.id)
          .map((issue) => Number(issue.identifier.split("-").at(-1)) || 0),
      ) + 1
    const identifier = `${team.key}-${number}`
    const id = newId("issue")
    const createdAt = now()
    const issue: FakeIssue = {
      id,
      identifier,
      title: stringOf(input.title),
      description: typeof input.description === "string" ? input.description : null,
      teamId: team.id,
      stateId,
      assigneeId: typeof input.assigneeId === "string" ? input.assigneeId : null,
      priority: issuePriority(input),
      estimate: numberOrNull(input.estimate),
      dueDate: typeof input.dueDate === "string" ? input.dueDate : null,
      projectId: typeof input.projectId === "string" ? input.projectId : null,
      cycleId: typeof input.cycleId === "string" ? input.cycleId : null,
      parentId: typeof input.parentId === "string" ? input.parentId : null,
      labelIds: Array.isArray(input.labelIds)
        ? input.labelIds.filter((entry): entry is string => typeof entry === "string")
        : [],
      createdAt,
      updatedAt: createdAt,
      archivedAt: null,
      trashed: false,
      url: `https://linear.app/${organization.urlKey}/issue/${identifier}/${slug(stringOf(input.title))}`,
      creatorId: viewerId,
    }
    issues.set(id, issue)
    return issue
  }

  const createProjectFrom = (input: RecordValue, viewerId: string): FakeProject => {
    void viewerId
    const id = newId("project")
    const name = stringOf(input.name)
    const createdAt = now()
    const project: FakeProject = {
      id,
      name,
      slugId: slug(name),
      description: typeof input.description === "string" ? input.description : "",
      content: typeof input.content === "string" ? input.content : null,
      status: { id: "status-backlog", name: "Backlog", type: "backlog" },
      leadId: typeof input.leadId === "string" ? input.leadId : null,
      startDate: typeof input.startDate === "string" ? input.startDate : null,
      targetDate: typeof input.targetDate === "string" ? input.targetDate : null,
      priority: issuePriority(input),
      progress: 0,
      url: `https://linear.app/${organization.urlKey}/project/${slug(name)}`,
      archivedAt: null,
      trashed: false,
      createdAt,
      updatedAt: createdAt,
      teamIds: Array.isArray(input.teamIds)
        ? input.teamIds.filter((entry): entry is string => typeof entry === "string")
        : [],
    }
    projects.set(id, project)
    return project
  }

  const createLabelFrom = (input: RecordValue): FakeLabel => {
    const team = teamById(input.teamId)
    if (team === undefined) {
      throw new GraphqlRefusal("Team not found", "INVALID_INPUT", "invalid input")
    }
    const id = newId("label")
    const label: FakeLabel = {
      id,
      name: stringOf(input.name),
      color: typeof input.color === "string" ? input.color : DEFAULT_LABEL_COLOR,
      description: typeof input.description === "string" ? input.description : null,
      teamId: team.id,
      parentId: null,
      isGroup: false,
      archivedAt: null,
    }
    labels.set(id, label)
    return label
  }

  const createDocumentFrom = (input: RecordValue, viewerId: string): FakeDocument => {
    const id = newId("document")
    const title = stringOf(input.title)
    const createdAt = now()
    const parent =
      typeof input.parentDocumentId === "string" ? findDocument(input.parentDocumentId) : undefined
    const document: FakeDocument = {
      id,
      title,
      content: typeof input.content === "string" ? input.content : null,
      url: `https://linear.app/${organization.urlKey}/document/${slug(title)}-${id}`,
      slugId: `${slug(title)}-${id}`,
      teamId: typeof input.teamId === "string" ? input.teamId : (parent?.teamId ?? null),
      projectId:
        typeof input.projectId === "string" ? input.projectId : (parent?.projectId ?? null),
      issueId: typeof input.issueId === "string" ? input.issueId : (parent?.issueId ?? null),
      parentDocumentId: parent?.id ?? null,
      personalUserId:
        typeof input.personalUserId === "string"
          ? input.personalUserId
          : (parent?.personalUserId ?? null),
      isWorkspaceLevel: parent?.isWorkspaceLevel ?? false,
      archivedAt: null,
      trashed: false,
      createdAt,
      updatedAt: createdAt,
      creatorId: viewerId,
      updatedById: viewerId,
    }
    documents.set(id, document)
    return document
  }

  const handle = (operation: string, variables: RecordValue, viewerId: string): unknown => {
    const first = numberOrNull(variables.first) ?? undefined
    const after = typeof variables.after === "string" ? variables.after : undefined
    const includeArchived = booleanOf(variables.includeArchived)
    const includeDisabled = booleanOf(variables.includeDisabled)
    switch (operation) {
      case "Viewer": {
        const viewer = users.get(viewerId)
        if (viewer === undefined)
          throw new GraphqlRefusal("Viewer not found", "INVALID_INPUT", "invalid input")
        return { viewer: { ...viewer, organization } }
      }
      case "Team": {
        const team = teamById(variables.id)
        if (team === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        return { team: teamFacts(team) }
      }
      case "Teams": {
        const filter = variables.filter
        validateTeamsFilter(filter)
        const nodes = [...teams.values()]
          .filter(
            (team) => teamMatches(team, filter) && (includeArchived || team.archivedAt === null),
          )
          .map(teamFacts)
        return { teams: pageOf(nodes, first, after) }
      }
      case "TeamMembers": {
        const team = teamById(variables.team)
        if (team === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const filter = variables.filter
        const usersOfTeam = team.memberIds.flatMap((id) => {
          const user = users.get(id)
          return user === undefined || (!includeDisabled && !user.active) ? [] : [user]
        })
        const nodes = usersOfTeam
          .filter((user) => userMatches(user, filter))
          .map((user) => ({ ...user }))
        return {
          team: {
            ...teamFacts(team),
            members: pageOf(nodes, first, after),
          },
        }
      }
      case "Users": {
        const filter = variables.filter
        const nodes = [...users.values()]
          .filter((user) => (includeDisabled || user.active) && userMatches(user, filter))
          .map((user) => ({ ...user }))
        return { users: pageOf(nodes, first, after) }
      }
      case "User": {
        const user = users.get(stringOf(variables.id))
        if (user === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        return { user: { ...user } }
      }
      case "WorkflowStates": {
        const filter = variables.filter
        validateTeamFilter(filter)
        const nodes = [...states.values()]
          .filter((state) => {
            if (state.archivedAt !== null) return false
            if (!isRecord(filter)) return true
            if (filter.team !== undefined && !matchId(state.teamId, filter.team)) return false
            if (filter.id !== undefined && !matchId(state.id, filter.id)) return false
            return true
          })
          .sort((a, b) => a.position - b.position)
          .map(stateFacts)
        return { workflowStates: pageOf(nodes, first, after) }
      }
      case "WorkflowState": {
        const state = states.get(stringOf(variables.id))
        if (state === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        return { workflowState: stateFacts(state) }
      }
      case "IssueLabels": {
        const filter = variables.filter
        validateTeamFilter(filter)
        const nodes = [...labels.values()]
          .filter((label) => label.archivedAt === null && labelMatches(label, filter))
          .map(labelFacts)
        return { issueLabels: pageOf(nodes, first, after) }
      }
      case "Cycles": {
        const filter = variables.filter
        validateTeamFilter(filter)
        const nodes = [...cycles.values()]
          .filter((cycle) => cycle.archivedAt === null && cycleMatches(cycle, filter))
          .map(cycleFacts)
        return { cycles: pageOf(nodes, first, after) }
      }
      case "Cycle": {
        const cycle = cycles.get(stringOf(variables.id))
        if (cycle === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        return { cycle: cycleFacts(cycle) }
      }
      case "Projects": {
        const filter = variables.filter
        validateTeamFilter(filter)
        const nodes = [...projects.values()]
          .filter(
            (project) =>
              projectMatches(project, filter) &&
              (includeArchived
                ? !project.trashed
                : project.archivedAt === null && !project.trashed),
          )
          .map(projectFacts)
        return { projects: pageOf(nodes, first, after) }
      }
      case "Project": {
        const project = findProject(stringOf(variables.id))
        if (project === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        return { project: projectFacts(project) }
      }
      case "Documents": {
        const filter = variables.filter
        validateTeamFilter(filter)
        const nodes = [...documents.values()]
          .filter(
            (document) =>
              documentMatches(document, filter) &&
              (includeArchived
                ? !document.trashed
                : document.archivedAt === null && !document.trashed),
          )
          .map(documentFacts)
        return { documents: pageOf(nodes, first, after) }
      }
      case "Document": {
        const document = findDocument(stringOf(variables.id))
        if (document === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        return { document: documentFacts(document) }
      }
      case "SearchIssues": {
        const term = stringOf(variables.term).toLowerCase()
        const teamId = variables.teamId === undefined ? undefined : requireTeamId(variables.teamId)
        const includeComments = booleanOf(variables.includeComments)
        const nodes = [...issues.values()]
          .filter((issue) => teamId === undefined || issue.teamId === teamId)
          .filter((issue) =>
            includeArchived ? !issue.trashed : issue.archivedAt === null && !issue.trashed,
          )
          .filter((issue) => {
            if (term === "") return true
            if (
              issue.title.toLowerCase().includes(term) ||
              (issue.description ?? "").toLowerCase().includes(term)
            ) {
              return true
            }
            return (
              includeComments &&
              [...comments.values()].some(
                (comment) =>
                  comment.issueId === issue.id && comment.body.toLowerCase().includes(term),
              )
            )
          })
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map(issueFacts)
        return { searchIssues: pageOf(nodes, first, after) }
      }
      case "Issues": {
        const filter = variables.filter
        validateTeamFilter(filter)
        const nodes = [...issues.values()]
          .filter(
            (issue) =>
              issueMatches(issue, filter) &&
              (includeArchived ? !issue.trashed : issue.archivedAt === null && !issue.trashed),
          )
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map(issueFacts)
        return { issues: pageOf(nodes, first, after) }
      }
      case "Issue": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        return { issue: issueFacts(issue) }
      }
      case "IssueWithChildren": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const children = [...issues.values()]
          .filter((child) => child.parentId === issue.id)
          .map((child) => issueFacts(child))
        return {
          issue: {
            ...issueFacts(issue),
            children: pageOf(children, 250, undefined),
          },
        }
      }
      case "IssueComments": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const nodes = [...comments.values()]
          .filter((comment) => comment.issueId === issue.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(commentFacts)
        return {
          issue: {
            ...issueFacts(issue),
            comments: pageOf(nodes, first, after),
          },
        }
      }
      case "IssueChildren": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const nodes = [...issues.values()]
          .filter((child) => child.parentId === issue.id)
          .map((child) => issueFacts(child))
        return {
          issue: {
            ...issueFacts(issue),
            children: pageOf(nodes, first, after),
          },
        }
      }
      case "IssueRelations": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const outgoing = [...relations.values()]
          .filter((relation) => relation.issueId === issue.id)
          .map((relation) => {
            const related = issues.get(relation.relatedIssueId)
            return {
              id: relation.id,
              type: relation.type,
              createdAt: relation.createdAt,
              issue: issueRef(issue),
              relatedIssue: related === undefined ? null : issueRef(related),
            }
          })
        const incoming = [...relations.values()]
          .filter((relation) => relation.relatedIssueId === issue.id)
          .map((relation) => {
            const source = issues.get(relation.issueId)
            return {
              id: relation.id,
              type: relation.type,
              createdAt: relation.createdAt,
              issue: source === undefined ? null : issueRef(source),
              relatedIssue: issueRef(issue),
            }
          })
        return {
          issue: {
            ...issueFacts(issue),
            relations: pageOf(
              outgoing,
              first,
              typeof variables.outgoingAfter === "string" ? variables.outgoingAfter : undefined,
            ),
            inverseRelations: pageOf(
              incoming,
              first,
              typeof variables.incomingAfter === "string" ? variables.incomingAfter : undefined,
            ),
          },
        }
      }
      case "IssueHistory": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const nodes = [...history.values()]
          .filter((entry) => entry.issueId === issue.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(historyFacts)
        return {
          issue: {
            ...issueFacts(issue),
            history: pageOf(nodes, first, after),
          },
        }
      }
      case "IssueAttachments": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const nodes = [...attachments.values()]
          .filter((attachment) => attachment.issueId === issue.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(attachmentFacts)
        return {
          issue: {
            ...issueFacts(issue),
            attachments: pageOf(nodes, first, after),
          },
        }
      }
      case "Notifications": {
        const filter = variables.filter
        const nodes = [...notifications.values()]
          .filter((notification) => {
            if (!isRecord(filter)) return true
            if (
              filter.createdAt !== undefined &&
              !matchDate(notification.createdAt, filter.createdAt)
            ) {
              return false
            }
            return true
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(notificationFacts)
        return { notifications: pageOf(nodes, first, after) }
      }
      case "IssueCreate": {
        const input = isRecord(variables.input) ? variables.input : {}
        validateTeamInputs(input)
        return {
          issueCreate: { success: true, issue: issueFacts(createIssueFrom(input, viewerId)) },
        }
      }
      case "IssueUpdate": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const input = isRecord(variables.input) ? variables.input : {}
        validateTeamInputs(input)
        applyIssueUpdate(issue, input)
        return { issueUpdate: { success: true, issue: issueFacts(issue) } }
      }
      case "CommentCreate": {
        const input = isRecord(variables.input) ? variables.input : {}
        const issue = findIssue(stringOf(input.issueId))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const id = newId("comment")
        const createdAt = now()
        const comment: FakeComment = {
          id,
          issueId: issue.id,
          body: stringOf(input.body),
          createdAt,
          updatedAt: createdAt,
          userId: viewerId,
          parentId: typeof input.parentId === "string" ? input.parentId : null,
          resolvedAt: null,
          url: `${issue.url}#comment-${id}`,
        }
        comments.set(id, comment)
        return { commentCreate: { success: true, comment: commentFacts(comment) } }
      }
      case "IssueLabelCreate": {
        const input = isRecord(variables.input) ? variables.input : {}
        validateTeamInputs(input)
        return {
          issueLabelCreate: {
            success: true,
            issueLabel: labelFacts(createLabelFrom(input)),
          },
        }
      }
      case "ProjectCreate": {
        const input = isRecord(variables.input) ? variables.input : {}
        validateTeamInputs(input)
        return {
          projectCreate: {
            success: true,
            project: projectFacts(createProjectFrom(input, viewerId)),
          },
        }
      }
      case "ProjectUpdate": {
        const project = findProject(stringOf(variables.id))
        if (project === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const input = isRecord(variables.input) ? variables.input : {}
        validateTeamInputs(input)
        applyProjectUpdate(project, input)
        return { projectUpdate: { success: true, project: projectFacts(project) } }
      }
      case "DocumentCreate": {
        const input = isRecord(variables.input) ? variables.input : {}
        validateTeamInputs(input)
        return {
          documentCreate: {
            success: true,
            document: documentFacts(createDocumentFrom(input, viewerId)),
          },
        }
      }
      case "DocumentUpdate": {
        const document = findDocument(stringOf(variables.id))
        if (document === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const input = isRecord(variables.input) ? variables.input : {}
        validateTeamInputs(input)
        applyDocumentUpdate(document, input)
        return { documentUpdate: { success: true, document: documentFacts(document) } }
      }
      case "IssueArchive": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const archivedAt = now()
        issue.archivedAt = archivedAt
        for (const child of issues.values()) {
          if (child.parentId === issue.id) child.archivedAt = archivedAt
        }
        return { issueArchive: { success: true, entity: issueFacts(issue) } }
      }
      case "IssueDelete": {
        const issue = findIssue(stringOf(variables.id))
        if (issue === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const archivedAt = now()
        issue.trashed = true
        issue.archivedAt = archivedAt
        for (const child of issues.values()) {
          if (child.parentId === issue.id && !child.trashed) {
            child.trashed = true
            child.archivedAt = archivedAt
          }
        }
        return { issueDelete: { success: true, entity: issueFacts(issue) } }
      }
      case "ProjectDelete": {
        const project = findProject(stringOf(variables.id))
        if (project === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        project.archivedAt = now()
        project.trashed = true
        return { projectDelete: { success: true, entity: projectFacts(project) } }
      }
      case "DocumentDelete": {
        const document = findDocument(stringOf(variables.id))
        if (document === undefined) {
          throw new GraphqlRefusal("Entity not found", "INVALID_INPUT", "invalid input")
        }
        const archivedAt = now()
        document.trashed = true
        document.archivedAt = archivedAt
        for (const child of documents.values()) {
          if (child.parentDocumentId === document.id) {
            child.trashed = true
            child.archivedAt = archivedAt
          }
        }
        return { documentDelete: { success: true, entity: documentFacts(document) } }
      }
      default:
        throw new GraphqlRefusal(
          `Unknown operation ${operation}`,
          "GRAPHQL_VALIDATION_FAILED",
          "graphql error",
          400,
        )
    }
  }

  const headersFor = (extra: Readonly<Record<string, string>> | undefined) => ({
    "content-type": "application/json; charset=utf-8",
    "x-ratelimit-requests-limit": "2500",
    "x-ratelimit-requests-remaining": "2499",
    "x-ratelimit-requests-reset": "1767312000000",
    "x-complexity": "1",
    "x-ratelimit-complexity-limit": "3000000",
    "x-ratelimit-complexity-remaining": "2999999",
    "x-ratelimit-complexity-reset": "1767312000000",
    ...(extra ?? {}),
  })

  const sendJson = (
    res: ServerResponse,
    status: number,
    body: unknown,
    headers?: Readonly<Record<string, string>>,
  ) => {
    res.writeHead(status, headersFor(headers))
    res.end(JSON.stringify(body))
  }

  const sendInjected = (res: ServerResponse, injected: Injected) => {
    if (injected.body !== undefined) {
      res.writeHead(injected.status, headersFor(injected.headers))
      res.end(injected.body)
      return
    }
    if (injected.errors !== undefined) {
      sendJson(res, injected.status, { errors: injected.errors }, injected.headers)
      return
    }
    if (injected.data !== undefined) {
      sendJson(res, injected.status, { data: injected.data }, injected.headers)
      return
    }
    sendJson(res, injected.status, {}, injected.headers)
  }

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    const raw = Buffer.concat(chunks)
    if (
      req.method !== "POST" ||
      new URL(req.url ?? "/", "http://localhost").pathname !== "/graphql"
    ) {
      sendJson(res, 404, { errors: [{ message: "Not found" }] })
      return
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw.toString("utf8"))
    } catch {
      sendJson(res, 400, { errors: [{ message: "The request is not JSON" }] })
      return
    }
    const body = isRecord(parsed) ? parsed : {}
    const operationName = stringOf(body.operationName)
    const query = stringOf(body.query)
    const variables = isRecord(body.variables) ? body.variables : {}
    seen.push({
      operationName,
      query,
      variables,
      headers: req.headers,
      body: raw,
    })
    const injected = failures.get(operationName) ?? rawResponses.get(operationName)
    if (injected !== undefined) {
      sendInjected(res, injected)
      return
    }
    const authorization = req.headers.authorization
    const viewerId = typeof authorization === "string" ? keys.get(authorization) : undefined
    if (viewerId === undefined) {
      sendJson(res, 401, {
        errors: [
          {
            message: "Authentication required, not authenticated",
            extensions: {
              type: "authentication error",
              code: "AUTHENTICATION_ERROR",
              statusCode: 401,
              userError: true,
              userPresentableMessage: "You need to authenticate to access this operation.",
            },
          },
        ],
      })
      return
    }
    try {
      const data = handle(operationName, variables, viewerId)
      sendJson(res, 200, { data })
    } catch (error) {
      if (error instanceof GraphqlRefusal) {
        sendJson(res, error.status, {
          errors: [
            {
              message: error.message,
              extensions: {
                type: error.type,
                code: error.code,
                userError: true,
                userPresentableMessage: error.message,
                statusCode: error.status,
              },
            },
          ],
        })
        return
      }
      throw error
    }
  })

  let origin = ""
  const addNotification = (input: {
    readonly type: string
    readonly issueId?: string
    readonly commentId?: string
    readonly actorId?: string | null
    readonly createdAt?: string
    readonly category?: string
    readonly readAt?: string | null
  }): FakeNotification => {
    const createdAt = input.createdAt ?? now()
    const id = newId("notification")
    const notification: FakeNotification = {
      id,
      type: input.type,
      category: input.category ?? notificationCategory(input.type),
      createdAt,
      updatedAt: createdAt,
      readAt: input.readAt ?? null,
      actorId: input.actorId === undefined ? BOB.id : input.actorId,
      issueId: input.issueId ?? null,
      commentId: input.commentId ?? null,
    }
    notifications.set(id, notification)
    return notification
  }

  return {
    organization,
    users,
    teams,
    states,
    labels,
    cycles,
    projects,
    documents,
    issues,
    comments,
    relations,
    history,
    attachments,
    notifications,
    keys,
    seen,
    addNotification,
    fail(operation: string, injected: Injected) {
      failures.set(operation, injected)
    },
    clearFailures() {
      failures.clear()
      rawResponses.clear()
    },
    raw(operation: string, injected: Injected) {
      rawResponses.set(operation, injected)
    },
    calls(operation: string) {
      return seen.filter((request) => request.operationName === operation)
    },
    last(operation: string) {
      return seen.filter((request) => request.operationName === operation).at(-1)
    },
    async listen(): Promise<string> {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
      const address = server.address() as AddressInfo
      origin = `http://127.0.0.1:${address.port}`
      return origin
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
    get url() {
      return `${origin}/graphql`
    },
    get origin() {
      return origin
    },
  }
}

function notificationCategory(type: string): string {
  switch (type) {
    case "issueAssignedToYou":
    case "issueUnassignedFromYou":
      return "assignments"
    case "issueMention":
    case "issueCommentMention":
      return "mentions"
    case "issueNewComment":
    case "issueCommentReaction":
    case "issueEmojiReaction":
      return "commentsAndReplies"
    case "issueStatusChanged":
      return "statusChanges"
    default:
      return "system"
  }
}

export type FakeLinear = ReturnType<typeof createFakeLinear>
