import { z } from "zod"

const Id = z.string()
const Name = z.string()

export const OrganizationSchema = z
  .object({
    id: Id,
    name: Name,
    urlKey: z.string(),
  })
  .strip()

export const ViewerSchema = z
  .object({
    id: Id,
    name: Name,
    email: z.string(),
    organization: OrganizationSchema,
  })
  .strip()

export type LinearOrganization = z.infer<typeof OrganizationSchema>
export type LinearViewer = z.infer<typeof ViewerSchema>

export const UserRefSchema = z
  .object({
    id: Id,
    name: Name,
  })
  .strip()

export type LinearUserRef = z.infer<typeof UserRefSchema>

export const TeamRefSchema = z
  .object({
    id: Id,
    key: z.string(),
    name: Name,
    visibility: z.string(),
  })
  .strip()

export const TeamSchema = z
  .object({
    id: Id,
    key: z.string(),
    name: Name,
    description: z.string().nullable(),
    visibility: z.string(),
    archivedAt: z.string().nullable(),
  })
  .strip()

export const StateRefSchema = z
  .object({
    id: Id,
    name: Name,
    type: z.string(),
  })
  .strip()

export const LabelRefSchema = z
  .object({
    id: Id,
    name: Name,
  })
  .strip()

export const CycleRefSchema = z
  .object({
    id: Id,
    name: z.string().nullable(),
    number: z.number(),
  })
  .strip()

export const ProjectRefSchema = z
  .object({
    id: Id,
    name: Name,
    slugId: z.string(),
  })
  .strip()

export const ProjectStatusSchema = z
  .object({
    id: Id,
    name: Name,
    type: z.string(),
  })
  .strip()

export const IssueRefSchema = z
  .object({
    id: Id,
    identifier: z.string(),
    title: Name,
    url: z.string(),
    state: StateRefSchema.nullable(),
    team: TeamRefSchema.nullable(),
  })
  .strip()

export type LinearIssueRef = z.infer<typeof IssueRefSchema>

export const IssueSummarySchema = z
  .object({
    id: Id,
    identifier: z.string(),
    title: Name,
    state: StateRefSchema,
    assignee: UserRefSchema.nullable(),
    priority: z.number(),
    priorityLabel: z.string(),
    updatedAt: z.string(),
    createdAt: z.string(),
    url: z.string(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean().nullable(),
    team: TeamRefSchema,
  })
  .strip()

export const PageInfoSchema = z
  .object({
    hasNextPage: z.boolean(),
    endCursor: z.string().nullable(),
  })
  .strip()

export const TeamPageSchema = z
  .object({
    nodes: z.array(TeamSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export type LinearTeam = z.infer<typeof TeamSchema>
export type LinearTeamPage = z.infer<typeof TeamPageSchema>

export const IssueDetailsSchema = z
  .object({
    id: Id,
    identifier: z.string(),
    title: Name,
    description: z.string().nullable(),
    state: StateRefSchema,
    assignee: UserRefSchema.nullable(),
    priority: z.number(),
    priorityLabel: z.string(),
    estimate: z.number().nullable(),
    dueDate: z.string().nullable(),
    updatedAt: z.string(),
    createdAt: z.string(),
    url: z.string(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean().nullable(),
    team: TeamRefSchema,
    project: ProjectRefSchema.nullable(),
    cycle: CycleRefSchema.nullable(),
    parent: IssueRefSchema.nullable(),
    labels: z
      .object({
        nodes: z.array(LabelRefSchema),
      })
      .strip(),
    creator: UserRefSchema.nullable(),
  })
  .strip()

export const IssueFactsSchema = z
  .object({
    id: Id,
    identifier: z.string(),
    title: Name,
    state: StateRefSchema,
    assignee: UserRefSchema.nullable(),
    priority: z.number(),
    priorityLabel: z.string(),
    estimate: z.number().nullable(),
    dueDate: z.string().nullable(),
    updatedAt: z.string(),
    createdAt: z.string(),
    url: z.string(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean().nullable(),
    team: TeamRefSchema,
    project: ProjectRefSchema.nullable(),
    cycle: CycleRefSchema.nullable(),
    parent: IssueRefSchema.nullable(),
    labels: z.array(LabelRefSchema),
    creator: UserRefSchema.nullable(),
  })
  .strip()

export type LinearIssueSummary = z.infer<typeof IssueSummarySchema>
export type LinearIssueDetails = z.infer<typeof IssueDetailsSchema>
export type LinearIssueFacts = z.infer<typeof IssueFactsSchema>

export const IssuePageSchema = z
  .object({
    nodes: z.array(IssueSummarySchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const IssueWithChildrenSchema = z
  .object({
    issue: z
      .object({
        id: Id,
        identifier: z.string(),
        title: Name,
        state: StateRefSchema,
        assignee: UserRefSchema.nullable(),
        priority: z.number(),
        priorityLabel: z.string(),
        updatedAt: z.string(),
        createdAt: z.string(),
        url: z.string(),
        archivedAt: z.string().nullable(),
        trashed: z.boolean().nullable(),
        team: TeamRefSchema,
        children: IssuePageSchema,
      })
      .strip(),
  })
  .strip()

export const CommentSchema = z
  .object({
    id: Id,
    body: z.string(),
    url: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    parentId: z.string().nullable(),
    resolvedAt: z.string().nullable(),
    user: UserRefSchema.nullable(),
  })
  .strip()

export const CommentRefSchema = z
  .object({
    id: Id,
    body: z.string(),
    url: z.string(),
  })
  .strip()

export const CommentPageSchema = z
  .object({
    nodes: z.array(CommentSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const IssueCommentsSchema = z
  .object({
    issue: z
      .object({
        id: Id,
        identifier: z.string(),
        title: Name,
        state: StateRefSchema,
        assignee: UserRefSchema.nullable(),
        priority: z.number(),
        priorityLabel: z.string(),
        updatedAt: z.string(),
        createdAt: z.string(),
        url: z.string(),
        archivedAt: z.string().nullable(),
        trashed: z.boolean().nullable(),
        team: TeamRefSchema,
        comments: CommentPageSchema,
      })
      .strip(),
  })
  .strip()

export const IssueChildrenSchema = z
  .object({
    issue: z
      .object({
        id: Id,
        identifier: z.string(),
        title: Name,
        state: StateRefSchema,
        assignee: UserRefSchema.nullable(),
        priority: z.number(),
        priorityLabel: z.string(),
        updatedAt: z.string(),
        createdAt: z.string(),
        url: z.string(),
        archivedAt: z.string().nullable(),
        trashed: z.boolean().nullable(),
        team: TeamRefSchema,
        children: IssuePageSchema,
      })
      .strip(),
  })
  .strip()

export const IssueRelationSchema = z
  .object({
    id: Id,
    type: z.string(),
    issue: IssueRefSchema,
    relatedIssue: IssueRefSchema,
  })
  .strip()

export const IssueRelationPageSchema = z
  .object({
    nodes: z.array(IssueRelationSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const IssueRelationsSchema = z
  .object({
    issue: z
      .object({
        id: Id,
        identifier: z.string(),
        title: Name,
        state: StateRefSchema,
        assignee: UserRefSchema.nullable(),
        priority: z.number(),
        priorityLabel: z.string(),
        updatedAt: z.string(),
        createdAt: z.string(),
        url: z.string(),
        archivedAt: z.string().nullable(),
        trashed: z.boolean().nullable(),
        team: TeamRefSchema,
        relations: IssueRelationPageSchema,
        inverseRelations: IssueRelationPageSchema,
      })
      .strip(),
  })
  .strip()

export const IssueHistoryEntrySchema = z
  .object({
    id: Id,
    createdAt: z.string(),
    actor: UserRefSchema.nullable(),
    updatedDescription: z.boolean().nullable(),
    fromTitle: z.string().nullable(),
    toTitle: z.string().nullable(),
    fromState: StateRefSchema.nullable(),
    toState: StateRefSchema.nullable(),
    fromAssignee: UserRefSchema.nullable(),
    toAssignee: UserRefSchema.nullable(),
    fromPriority: z.number().nullable(),
    toPriority: z.number().nullable(),
    fromEstimate: z.number().nullable(),
    toEstimate: z.number().nullable(),
    fromProject: ProjectRefSchema.nullable(),
    toProject: ProjectRefSchema.nullable(),
    fromCycle: CycleRefSchema.nullable(),
    toCycle: CycleRefSchema.nullable(),
    fromParent: IssueRefSchema.nullable(),
    toParent: IssueRefSchema.nullable(),
    addedLabels: z.array(LabelRefSchema),
    removedLabels: z.array(LabelRefSchema),
    archived: z.boolean().nullable(),
    trashed: z.boolean().nullable(),
  })
  .strip()

export const IssueHistoryPageSchema = z
  .object({
    nodes: z.array(IssueHistoryEntrySchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const IssueHistorySchema = z
  .object({
    issue: z
      .object({
        id: Id,
        identifier: z.string(),
        title: Name,
        state: StateRefSchema,
        assignee: UserRefSchema.nullable(),
        priority: z.number(),
        priorityLabel: z.string(),
        updatedAt: z.string(),
        createdAt: z.string(),
        url: z.string(),
        archivedAt: z.string().nullable(),
        trashed: z.boolean().nullable(),
        team: TeamRefSchema,
        history: IssueHistoryPageSchema,
      })
      .strip(),
  })
  .strip()

export const AttachmentSchema = z
  .object({
    id: Id,
    title: Name,
    subtitle: z.string().nullable(),
    url: z.string(),
    sourceType: z.string().nullable(),
    createdAt: z.string(),
    creator: UserRefSchema.nullable(),
  })
  .strip()

export const AttachmentPageSchema = z
  .object({
    nodes: z.array(AttachmentSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const IssueAttachmentsSchema = z
  .object({
    issue: z
      .object({
        id: Id,
        identifier: z.string(),
        title: Name,
        state: StateRefSchema,
        assignee: UserRefSchema.nullable(),
        priority: z.number(),
        priorityLabel: z.string(),
        updatedAt: z.string(),
        createdAt: z.string(),
        url: z.string(),
        archivedAt: z.string().nullable(),
        trashed: z.boolean().nullable(),
        team: TeamRefSchema,
        attachments: AttachmentPageSchema,
      })
      .strip(),
  })
  .strip()

export type LinearIssuePage = z.infer<typeof IssuePageSchema>
export type LinearIssueWithChildren = z.infer<typeof IssueWithChildrenSchema>["issue"]
export type LinearComment = z.infer<typeof CommentSchema>
export type LinearIssueComments = z.infer<typeof IssueCommentsSchema>["issue"]
export type LinearIssueChildren = z.infer<typeof IssueChildrenSchema>["issue"]
export type LinearIssueRelation = z.infer<typeof IssueRelationSchema>
export type LinearIssueRelations = z.infer<typeof IssueRelationsSchema>["issue"]
export type LinearIssueHistoryEntry = z.infer<typeof IssueHistoryEntrySchema>
export type LinearIssueHistory = z.infer<typeof IssueHistorySchema>["issue"]
export type LinearAttachment = z.infer<typeof AttachmentSchema>
export type LinearIssueAttachments = z.infer<typeof IssueAttachmentsSchema>["issue"]

export const UserSchema = z
  .object({
    id: Id,
    name: Name,
    displayName: z.string(),
    email: z.string(),
    active: z.boolean(),
    isAssignable: z.boolean(),
    isMentionable: z.boolean(),
    guest: z.boolean(),
    url: z.string(),
  })
  .strip()

export const UserPageSchema = z
  .object({
    nodes: z.array(UserSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const TeamMembersSchema = z
  .object({
    team: z
      .object({
        id: Id,
        key: z.string(),
        name: Name,
        description: z.string().nullable(),
        visibility: z.string(),
        archivedAt: z.string().nullable(),
        members: UserPageSchema,
      })
      .strip(),
  })
  .strip()

export const WorkflowStateSchema = z
  .object({
    id: Id,
    name: Name,
    type: z.string(),
    position: z.number(),
    team: TeamRefSchema,
    archivedAt: z.string().nullable(),
  })
  .strip()

export const WorkflowStatePageSchema = z
  .object({
    nodes: z.array(WorkflowStateSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const LabelSchema = z
  .object({
    id: Id,
    name: Name,
    color: z.string(),
    description: z.string().nullable(),
    team: TeamRefSchema.nullable(),
    parent: LabelRefSchema.nullable(),
    isGroup: z.boolean(),
    archivedAt: z.string().nullable(),
  })
  .strip()

export const LabelPageSchema = z
  .object({
    nodes: z.array(LabelSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const CycleSchema = z
  .object({
    id: Id,
    name: z.string().nullable(),
    number: z.number(),
    description: z.string().nullable(),
    startsAt: z.string(),
    endsAt: z.string(),
    isActive: z.boolean(),
    isFuture: z.boolean(),
    isPast: z.boolean(),
    isNext: z.boolean(),
    isPrevious: z.boolean(),
    progress: z.number(),
    team: TeamRefSchema,
    archivedAt: z.string().nullable(),
  })
  .strip()

export const CyclePageSchema = z
  .object({
    nodes: z.array(CycleSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const ProjectSchema = z
  .object({
    id: Id,
    name: Name,
    slugId: z.string(),
    description: z.string(),
    content: z.string().nullable(),
    status: ProjectStatusSchema,
    lead: UserRefSchema.nullable(),
    startDate: z.string().nullable(),
    targetDate: z.string().nullable(),
    priority: z.number(),
    priorityLabel: z.string(),
    progress: z.number(),
    url: z.string(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
    teams: z
      .object({
        nodes: z.array(TeamRefSchema),
      })
      .strip(),
  })
  .strip()

export const ProjectPageSchema = z
  .object({
    nodes: z.array(ProjectSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const ProjectFactsSchema = ProjectSchema.omit({ content: true })

export const DocumentRefSchema = z
  .object({
    id: Id,
    title: Name,
  })
  .strip()

export const DocumentProjectSchema = z
  .object({
    id: Id,
    name: Name,
    slugId: z.string(),
    teams: z
      .object({
        nodes: z.array(TeamRefSchema),
      })
      .strip(),
  })
  .strip()

export const DocumentSummarySchema = z
  .object({
    id: Id,
    title: Name,
    url: z.string(),
    slugId: z.string(),
    team: TeamRefSchema.nullable(),
    project: DocumentProjectSchema.nullable(),
    issue: IssueRefSchema.nullable(),
    parentDocument: DocumentRefSchema.nullable(),
    personalUser: UserRefSchema.nullable(),
    isWorkspaceLevel: z.boolean(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strip()

export const DocumentSchema = z
  .object({
    id: Id,
    title: Name,
    content: z.string().nullable(),
    url: z.string(),
    slugId: z.string(),
    team: TeamRefSchema.nullable(),
    project: DocumentProjectSchema.nullable(),
    issue: IssueRefSchema.nullable(),
    parentDocument: DocumentRefSchema.nullable(),
    personalUser: UserRefSchema.nullable(),
    isWorkspaceLevel: z.boolean(),
    archivedAt: z.string().nullable(),
    trashed: z.boolean().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
    creator: UserRefSchema.nullable(),
    updatedBy: UserRefSchema.nullable(),
  })
  .strip()

export const DocumentPageSchema = z
  .object({
    nodes: z.array(DocumentSummarySchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export const NotificationIssueSchema = z
  .object({
    id: Id,
    identifier: z.string(),
    title: Name,
    url: z.string(),
    team: TeamRefSchema,
    state: StateRefSchema,
  })
  .strip()

export const NotificationCommentSchema = z
  .object({
    id: Id,
    body: z.string(),
    url: z.string(),
  })
  .strip()

export const NotificationSchema = z
  .object({
    id: Id,
    type: z.string(),
    category: z.string().nullable().default(null),
    createdAt: z.string(),
    updatedAt: z.string(),
    readAt: z.string().nullable(),
    actor: UserRefSchema.nullable(),
    issue: NotificationIssueSchema.nullable().default(null),
    comment: NotificationCommentSchema.nullable().default(null),
  })
  .strip()

export const NotificationPageSchema = z
  .object({
    nodes: z.array(NotificationSchema),
    pageInfo: PageInfoSchema,
  })
  .strip()

export type LinearUser = z.infer<typeof UserSchema>
export type LinearTeamMembers = z.infer<typeof TeamMembersSchema>
export type LinearWorkflowState = z.infer<typeof WorkflowStateSchema>
export type LinearLabel = z.infer<typeof LabelSchema>
export type LinearCycle = z.infer<typeof CycleSchema>
export type LinearProject = z.infer<typeof ProjectSchema>
export type LinearProjectFacts = z.infer<typeof ProjectFactsSchema>
export type LinearDocumentSummary = z.infer<typeof DocumentSummarySchema>
export type LinearDocument = z.infer<typeof DocumentSchema>
export type LinearDocumentPage = z.infer<typeof DocumentPageSchema>
export type LinearNotification = z.infer<typeof NotificationSchema>
export type LinearNotificationPage = z.infer<typeof NotificationPageSchema>
export type LinearUserPage = z.infer<typeof UserPageSchema>
export type LinearWorkflowStatePage = z.infer<typeof WorkflowStatePageSchema>
export type LinearLabelPage = z.infer<typeof LabelPageSchema>
export type LinearCyclePage = z.infer<typeof CyclePageSchema>
export type LinearProjectPage = z.infer<typeof ProjectPageSchema>
