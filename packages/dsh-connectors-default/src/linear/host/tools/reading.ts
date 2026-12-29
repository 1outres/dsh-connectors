import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { oneLine, untrusted } from "../../../mail/library"
import type { LinearAccess } from "../access"
import { accessOf } from "../access"
import {
  attachmentData,
  attachmentLine,
  commentData,
  commentLine,
  cycleData,
  cycleLine,
  documentData,
  documentLine,
  documentLocation,
  fittedBody,
  historyData,
  historyLine,
  issueDetailData,
  issueLine,
  issueSummaryData,
  labelData,
  labelLine,
  pageData,
  pageNote,
  projectData,
  projectLine,
  relationData,
  relationLine,
  stateData,
  stateLine,
  teamData,
  teamLine,
  userData,
  userLine,
} from "../model/text"
import {
  DOCUMENT_RESULT_CHARS,
  given,
  issueIdOf,
  LIST_RESULT_CHARS,
  offsetOf,
  pageOf,
  pageParameters,
  pageSizeOf,
  priorityOf,
  projectIdOf,
  requiredText,
  teamIdOf,
  tool,
  UNTRUSTED,
} from "./kit"

const linesText = (
  label: string,
  lines: readonly string[],
  empty: string,
  page: {
    readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null }
  },
): string => {
  if (lines.length === 0) return empty
  return `${untrusted(label, lines.join("\n"))}\n${pageNote(page, lines.length)}`
}

const bodyOf = (
  label: string,
  body: string,
  offset: number,
  room: number,
  empty: string,
  again: (next: number) => string,
): { readonly text: string; readonly shown: number } => {
  if (offset > body.length) {
    throw new Error(`offset must be from 0 to ${body.length}, the length of the text`)
  }
  if (body === "") return { text: empty, shown: 0 }
  return fittedBody(label, body, offset, room, again)
}

const issueHeader = (issue: { readonly identifier: string; readonly title: string }): string =>
  `Issue ${issue.identifier}: ${oneLine(issue.title)}`

export function readingTools(): ConnectorTool<LinearAccess, undefined>[] {
  return [
    tool({
      name: "search_issues",
      description: `Search Linear issues by words with Linear's search, most relevant first. Search one team with team, and include comment text with include_comments. Linear limits search to 30 requests per minute. ${UNTRUSTED}`,
      parameters: {
        query: { type: "string", required: true, description: "The words to find." },
        team: {
          type: "string",
          description: "The team's id or key. Without it, search all teams.",
        },
        include_comments: { type: "boolean", description: "Also search comment text." },
        include_archived: { type: "boolean", description: "Also return archived issues." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Search Linear issues?",
        fields: [
          { label: "Query", value: args.query },
          { label: "Team", value: args.team ?? "all teams" },
        ],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const team = given(args.team)
        const teamId = team === undefined ? undefined : await teamIdOf(access, team, run.signal)
        const page = await access.client.searchIssues(
          {
            term: requiredText(args.query, "query"),
            ...(teamId === undefined ? {} : { teamId }),
            ...(args.include_comments === undefined
              ? {}
              : { includeComments: args.include_comments }),
            ...(args.include_archived === undefined
              ? {}
              : { includeArchived: args.include_archived }),
            ...pageOf(args),
          },
          run.signal,
        )
        return {
          text: linesText(
            "Linear issue search results",
            page.nodes.map(issueLine),
            "No issues found.",
            page,
          ),
          data: { issues: page.nodes.map(issueSummaryData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "list_issues",
      description: `List Linear issues, newest change first. Filter by team, assignee, workflow state, project, cycle, label, priority, title words or last change. ${UNTRUSTED}`,
      parameters: {
        team: { type: "string", description: "Only this team, by id or key." },
        assignee: {
          type: "string",
          description: "me, a user UUID, or none for issues with nobody assigned.",
        },
        state: { type: "string", description: "Only this workflow state UUID." },
        project: { type: "string", description: "Only this project, by UUID, slug or identifier." },
        cycle: { type: "string", description: "Only this cycle UUID." },
        label: { type: "string", description: "Only issues with this label UUID." },
        priority: {
          type: "string",
          enum: ["none", "urgent", "high", "medium", "low"],
          description: "Only this priority.",
        },
        query: { type: "string", description: "Only issues whose title contains these words." },
        updated_since: {
          type: "string",
          description: "Only issues changed at or after this time (ISO 8601).",
        },
        include_archived: { type: "boolean", description: "Also return archived issues." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Linear issues?",
        fields: [
          { label: "Team", value: args.team ?? "all teams" },
          { label: "Assignee", value: args.assignee ?? "anyone" },
        ],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const team = given(args.team)
        const teamId = team === undefined ? undefined : await teamIdOf(access, team, run.signal)
        const project = given(args.project)
        const projectId =
          project === undefined ? undefined : await projectIdOf(access, project, run.signal)
        const assignee = given(args.assignee)
        const assigneeId =
          assignee === undefined || assignee === "none"
            ? undefined
            : assignee === "me"
              ? access.viewerId
              : assignee
        const page = await access.client.issues(
          {
            ...(teamId === undefined ? {} : { teamId }),
            ...(assigneeId === undefined ? {} : { assigneeId }),
            ...(assignee === "none" ? { assigneeNone: true } : {}),
            ...(given(args.state) === undefined ? {} : { stateId: given(args.state) }),
            ...(projectId === undefined ? {} : { projectId }),
            ...(given(args.cycle) === undefined ? {} : { cycleId: given(args.cycle) }),
            ...(given(args.label) === undefined ? {} : { labelId: given(args.label) }),
            ...(args.priority === undefined ? {} : { priority: priorityOf(args.priority) }),
            ...(given(args.query) === undefined ? {} : { title: given(args.query) }),
            ...(given(args.updated_since) === undefined
              ? {}
              : { updatedSince: given(args.updated_since) }),
            ...(args.include_archived === undefined
              ? {}
              : { includeArchived: args.include_archived }),
            ...pageOf(args),
          },
          run.signal,
        )
        return {
          text: linesText("Linear issues", page.nodes.map(issueLine), "No issues found.", page),
          data: { issues: page.nodes.map(issueSummaryData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "get_issue",
      description: `Read one Linear issue: its description, state, assignee, priority, estimate, project, cycle, parent, labels and team. A long description comes in parts: call again with the offset it gives. ${UNTRUSTED}`,
      parameters: {
        issue: {
          type: "string",
          required: true,
          description: "The issue UUID or identifier (ENG-123).",
        },
        offset: {
          type: "integer",
          description: "Start at this character of the description; default 0.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Linear issue?",
        fields: [{ label: "Issue", value: args.issue }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const issue = await access.client.issue(requiredText(args.issue, "issue"), run.signal)
        const header = [
          issueHeader(issue),
          `Id: ${issue.id}`,
          `Link: ${issue.url}`,
          `Team: ${oneLine(issue.team.name)} (${issue.team.visibility})`,
          `State: ${oneLine(issue.state.name)} (${issue.state.type})`,
          `Assignee: ${issue.assignee === null ? "nobody" : oneLine(issue.assignee.name)}`,
          `Priority: ${oneLine(issue.priorityLabel)}`,
          `Estimate: ${issue.estimate === null ? "none" : String(issue.estimate)}`,
          `Due date: ${issue.dueDate ?? "none"}`,
          `Project: ${issue.project === null ? "none" : oneLine(issue.project.name)}`,
          `Cycle: ${
            issue.cycle === null
              ? "none"
              : oneLine(issue.cycle.name ?? `Cycle ${issue.cycle.number}`)
          }`,
          `Parent: ${
            issue.parent === null
              ? "none"
              : `${issue.parent.identifier} ${oneLine(issue.parent.title)}`
          }`,
          `Labels: ${
            issue.labels.nodes.length === 0
              ? "none"
              : issue.labels.nodes.map((label) => oneLine(label.name)).join(", ")
          }`,
          `Updated: ${issue.updatedAt}${
            issue.archivedAt === null ? "" : ` · archived ${issue.archivedAt}`
          }`,
        ].join("\n")
        const body = issue.description ?? ""
        const offset = offsetOf(args.offset)
        const fitted = bodyOf(
          `Linear issue ${issue.identifier}`,
          body,
          offset,
          DOCUMENT_RESULT_CHARS - header.length - 1,
          "No description.",
          (next) => `call linear_get_issue again with offset ${next}`,
        )
        return {
          text: `${header}\n${fitted.text}`,
          data: {
            issue: issueDetailData(issue),
            text: { offset, shown: fitted.shown, total: body.length },
          },
        }
      },
    }),
    tool({
      name: "list_issue_comments",
      description: `Read comments on a Linear issue, newest first. ${UNTRUSTED}`,
      parameters: {
        issue: { type: "string", required: true, description: "The issue UUID or identifier." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read comments on this Linear issue?",
        fields: [{ label: "Issue", value: args.issue }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const issue = await access.client.comments(
          requiredText(args.issue, "issue"),
          pageOf(args),
          run.signal,
        )
        return {
          text: `${issueHeader(issue)}\n${linesText(
            "Linear issue comments",
            issue.comments.nodes.map(commentLine),
            "No comments.",
            issue.comments,
          )}`,
          data: {
            issue: issueSummaryData(issue),
            comments: issue.comments.nodes.map(commentData),
            ...pageData(issue.comments),
          },
        }
      },
    }),
    tool({
      name: "list_sub_issues",
      description: `List the direct sub-issues of a Linear issue. For deeper levels, read the sub-issue's own sub-issues. ${UNTRUSTED}`,
      parameters: {
        issue: {
          type: "string",
          required: true,
          description: "The parent issue UUID or identifier.",
        },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List sub-issues of this Linear issue?",
        fields: [{ label: "Issue", value: args.issue }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const issue = await access.client.children(
          requiredText(args.issue, "issue"),
          pageOf(args),
          run.signal,
        )
        return {
          text: `${issueHeader(issue)}\n${linesText(
            "Linear sub-issues",
            issue.children.nodes.map(issueLine),
            "No sub-issues.",
            issue.children,
          )}`,
          data: {
            issue: issueSummaryData(issue),
            subIssues: issue.children.nodes.map(issueSummaryData),
            ...pageData(issue.children),
          },
        }
      },
    }),
    tool({
      name: "list_issue_relations",
      description: `Read what a Linear issue blocks, is blocked by, duplicates or is related to. Both directions are read in one call; each direction has its own cursor. ${UNTRUSTED}`,
      parameters: {
        issue: { type: "string", required: true, description: "The issue UUID or identifier." },
        limit: { type: "integer", description: "1 to 100 in each direction; default 50." },
        outgoing_cursor: {
          type: "string",
          description: "The next cursor for the relations from this issue.",
        },
        incoming_cursor: {
          type: "string",
          description: "The next cursor for the relations to this issue.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read relations of this Linear issue?",
        fields: [{ label: "Issue", value: args.issue }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const issue = await access.client.relations(
          requiredText(args.issue, "issue"),
          {
            first: pageSizeOf(args, 50),
            ...(given(args.outgoing_cursor) === undefined
              ? {}
              : { outgoingAfter: given(args.outgoing_cursor) }),
            ...(given(args.incoming_cursor) === undefined
              ? {}
              : { incomingAfter: given(args.incoming_cursor) }),
          },
          run.signal,
        )
        const outgoing = issue.relations.nodes.map((relation) => relationLine(relation, "outgoing"))
        const incoming = issue.inverseRelations.nodes.map((relation) =>
          relationLine(relation, "incoming"),
        )
        const lines = [...outgoing, ...incoming]
        const text =
          lines.length === 0
            ? "No relations."
            : `${untrusted("Linear issue relations", lines.join("\n"))}\n${pageNote(
                issue.relations,
                outgoing.length,
              )}\n${pageNote(issue.inverseRelations, incoming.length)}`
        return {
          text: `${issueHeader(issue)}\n${text}`,
          data: {
            issue: issueSummaryData(issue),
            outgoing: {
              relations: issue.relations.nodes.map((relation) =>
                relationData(relation, "outgoing"),
              ),
              ...pageData(issue.relations),
            },
            incoming: {
              relations: issue.inverseRelations.nodes.map((relation) =>
                relationData(relation, "incoming"),
              ),
              ...pageData(issue.inverseRelations),
            },
          },
        }
      },
    }),
    tool({
      name: "list_issue_history",
      description: `Read the change history of a Linear issue, newest first: who changed state, assignee, priority, estimate, project, cycle, parent, labels or description. ${UNTRUSTED}`,
      parameters: {
        issue: { type: "string", required: true, description: "The issue UUID or identifier." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read the history of this Linear issue?",
        fields: [{ label: "Issue", value: args.issue }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const issue = await access.client.history(
          requiredText(args.issue, "issue"),
          pageOf(args),
          run.signal,
        )
        return {
          text: `${issueHeader(issue)}\n${linesText(
            "Linear issue history",
            issue.history.nodes.map(historyLine),
            "No history.",
            issue.history,
          )}`,
          data: {
            issue: issueSummaryData(issue),
            history: issue.history.nodes.map(historyData),
            ...pageData(issue.history),
          },
        }
      },
    }),
    tool({
      name: "list_issue_attachments",
      description: `Read the links attached to a Linear issue. This reads their titles and URLs, not the files themselves. ${UNTRUSTED}`,
      parameters: {
        issue: { type: "string", required: true, description: "The issue UUID or identifier." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Read the attachments of this Linear issue?",
        fields: [{ label: "Issue", value: args.issue }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const issue = await access.client.attachments(
          requiredText(args.issue, "issue"),
          pageOf(args),
          run.signal,
        )
        return {
          text: `${issueHeader(issue)}\n${linesText(
            "Linear issue attachments",
            issue.attachments.nodes.map(attachmentLine),
            "No attachments.",
            issue.attachments,
          )}`,
          data: {
            issue: issueSummaryData(issue),
            attachments: issue.attachments.nodes.map(attachmentData),
            ...pageData(issue.attachments),
          },
        }
      },
    }),
    tool({
      name: "list_teams",
      description: `List the Linear teams this account can see. ${UNTRUSTED}`,
      parameters: { ...pageParameters },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: () => ({ title: "List Linear teams?", fields: [] }),
      async execute(args, run) {
        const page = await accessOf(run).client.teams(pageOf(args), run.signal)
        return {
          text: linesText("Linear teams", page.nodes.map(teamLine), "No teams.", page),
          data: { teams: page.nodes.map(teamData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "list_projects",
      description: `List Linear projects, by team or name. ${UNTRUSTED}`,
      parameters: {
        team: { type: "string", description: "Only projects of this team, by id or key." },
        query: { type: "string", description: "Only projects whose name contains these words." },
        include_archived: { type: "boolean", description: "Also return archived projects." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Linear projects?",
        fields: [{ label: "Team", value: args.team ?? "all teams" }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const team = given(args.team)
        const teamId = team === undefined ? undefined : await teamIdOf(access, team, run.signal)
        const page = await access.client.projects(
          {
            ...(teamId === undefined ? {} : { teamId }),
            ...(given(args.query) === undefined ? {} : { query: given(args.query) }),
            ...(args.include_archived === undefined
              ? {}
              : { includeArchived: args.include_archived }),
            ...pageOf(args),
          },
          run.signal,
        )
        return {
          text: linesText("Linear projects", page.nodes.map(projectLine), "No projects.", page),
          data: { projects: page.nodes.map(projectData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "get_project",
      description: `Read one Linear project: its status, lead, dates, teams and Markdown overview. A long overview comes in parts: call again with the offset it gives. ${UNTRUSTED}`,
      parameters: {
        project: {
          type: "string",
          required: true,
          description: "The project UUID, slug or identifier.",
        },
        offset: {
          type: "integer",
          description: "Start at this character of the overview; default 0.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Linear project?",
        fields: [{ label: "Project", value: args.project }],
      }),
      async execute(args, run) {
        const project = await accessOf(run).client.project(
          requiredText(args.project, "project"),
          run.signal,
        )
        const header = [
          `Project ${oneLine(project.name)}`,
          `Id: ${project.id}`,
          `Slug: ${project.slugId}`,
          `Link: ${project.url}`,
          `Status: ${oneLine(project.status.name)} (${project.status.type})`,
          `Lead: ${project.lead === null ? "nobody" : oneLine(project.lead.name)}`,
          `Priority: ${oneLine(project.priorityLabel)}`,
          `Start: ${project.startDate ?? "none"}`,
          `Target: ${project.targetDate ?? "none"}`,
          `Teams: ${
            project.teams.nodes.length === 0
              ? "none"
              : project.teams.nodes.map((team) => oneLine(team.name)).join(", ")
          }`,
          `Description: ${oneLine(project.description)}`,
          `Updated: ${project.updatedAt}${
            project.archivedAt === null ? "" : ` · archived ${project.archivedAt}`
          }`,
        ].join("\n")
        const body = project.content ?? ""
        const offset = offsetOf(args.offset)
        const fitted = bodyOf(
          `Linear project ${project.name}`,
          body,
          offset,
          DOCUMENT_RESULT_CHARS - header.length - 1,
          "No overview.",
          (next) => `call linear_get_project again with offset ${next}`,
        )
        return {
          text: `${header}\n${fitted.text}`,
          data: {
            project: projectData(project),
            text: { offset, shown: fitted.shown, total: body.length },
          },
        }
      },
    }),
    tool({
      name: "list_cycles",
      description: `List Linear cycles, by team and whether they are active, next, previous, future or past. ${UNTRUSTED}`,
      parameters: {
        team: { type: "string", description: "Only cycles of this team, by id or key." },
        status: {
          type: "string",
          enum: ["active", "next", "previous", "future", "past"],
          description: "Only cycles in this state.",
        },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Linear cycles?",
        fields: [{ label: "Team", value: args.team ?? "all teams" }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const team = given(args.team)
        const teamId = team === undefined ? undefined : await teamIdOf(access, team, run.signal)
        const page = await access.client.cycles(
          {
            ...(teamId === undefined ? {} : { teamId }),
            ...(args.status === undefined ? {} : { status: args.status }),
            ...pageOf(args),
          },
          run.signal,
        )
        return {
          text: linesText("Linear cycles", page.nodes.map(cycleLine), "No cycles.", page),
          data: { cycles: page.nodes.map(cycleData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "list_workflow_states",
      description: `List the workflow states (statuses) of Linear teams. ${UNTRUSTED}`,
      parameters: {
        team: { type: "string", description: "Only states of this team, by id or key." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Linear workflow states?",
        fields: [{ label: "Team", value: args.team ?? "all teams" }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const team = given(args.team)
        const teamId = team === undefined ? undefined : await teamIdOf(access, team, run.signal)
        const page = await access.client.workflowStates(
          {
            ...(teamId === undefined ? {} : { teamId }),
            ...pageOf(args),
          },
          run.signal,
        )
        return {
          text: linesText(
            "Linear workflow states",
            page.nodes.map(stateLine),
            "No workflow states.",
            page,
          ),
          data: { states: page.nodes.map(stateData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "list_labels",
      description: `List Linear issue labels, by team or name. ${UNTRUSTED}`,
      parameters: {
        team: { type: "string", description: "Only labels of this team, by id or key." },
        query: { type: "string", description: "Only labels whose name contains these words." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Linear labels?",
        fields: [{ label: "Team", value: args.team ?? "all teams" }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const team = given(args.team)
        const teamId = team === undefined ? undefined : await teamIdOf(access, team, run.signal)
        const page = await access.client.labels(
          {
            ...(teamId === undefined ? {} : { teamId }),
            ...(given(args.query) === undefined ? {} : { query: given(args.query) }),
            ...pageOf(args),
          },
          run.signal,
        )
        return {
          text: linesText("Linear labels", page.nodes.map(labelLine), "No labels.", page),
          data: { labels: page.nodes.map(labelData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "list_users",
      description: `List Linear users, or the members of one team. ${UNTRUSTED}`,
      parameters: {
        team: { type: "string", description: "Only members of this team, by id or key." },
        query: {
          type: "string",
          description: "Only users whose name, display name or email contains these words.",
        },
        include_disabled: { type: "boolean", description: "Also return disabled accounts." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Linear users?",
        fields: [{ label: "Team", value: args.team ?? "all users" }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const team = given(args.team)
        const page =
          team === undefined
            ? await access.client.users(
                {
                  ...(given(args.query) === undefined ? {} : { query: given(args.query) }),
                  ...(args.include_disabled === undefined
                    ? {}
                    : { includeDisabled: args.include_disabled }),
                  ...pageOf(args),
                },
                run.signal,
              )
            : (
                await access.client.teamMembers(
                  await teamIdOf(access, team, run.signal),
                  {
                    ...(given(args.query) === undefined ? {} : { query: given(args.query) }),
                    ...(args.include_disabled === undefined
                      ? {}
                      : { includeDisabled: args.include_disabled }),
                    ...pageOf(args),
                  },
                  run.signal,
                )
              ).team.members
        return {
          text: linesText("Linear users", page.nodes.map(userLine), "No users.", page),
          data: { users: page.nodes.map(userData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "list_documents",
      description: `List Linear documents, by team, project or issue, or by title words. ${UNTRUSTED}`,
      parameters: {
        team: { type: "string", description: "Only documents of this team, by id or key." },
        project: {
          type: "string",
          description: "Only documents of this project, by UUID, slug or identifier.",
        },
        issue: {
          type: "string",
          description: "Only documents of this issue, by UUID or identifier.",
        },
        query: { type: "string", description: "Only documents whose title contains these words." },
        include_archived: { type: "boolean", description: "Also return archived documents." },
        ...pageParameters,
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Linear documents?",
        fields: [{ label: "Team", value: args.team ?? "all teams" }],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const team = given(args.team)
        const project = given(args.project)
        const issue = given(args.issue)
        const teamId = team === undefined ? undefined : await teamIdOf(access, team, run.signal)
        const projectId =
          project === undefined ? undefined : await projectIdOf(access, project, run.signal)
        const issueId = issue === undefined ? undefined : await issueIdOf(access, issue, run.signal)
        const page = await access.client.documents(
          {
            ...(teamId === undefined ? {} : { teamId }),
            ...(projectId === undefined ? {} : { projectId }),
            ...(issueId === undefined ? {} : { issueId }),
            ...(given(args.query) === undefined ? {} : { query: given(args.query) }),
            ...(args.include_archived === undefined
              ? {}
              : { includeArchived: args.include_archived }),
            ...pageOf(args),
          },
          run.signal,
        )
        return {
          text: linesText("Linear documents", page.nodes.map(documentLine), "No documents.", page),
          data: { documents: page.nodes.map(documentData), ...pageData(page) },
        }
      },
    }),
    tool({
      name: "get_document",
      description: `Read one Linear document: its Markdown body, place, creator and update time. A long body comes in parts: call again with the offset it gives. ${UNTRUSTED}`,
      parameters: {
        document: {
          type: "string",
          required: true,
          description: "The document UUID or slug.",
        },
        offset: { type: "integer", description: "Start at this character of the body; default 0." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Linear document?",
        fields: [{ label: "Document", value: args.document }],
      }),
      async execute(args, run) {
        const document = await accessOf(run).client.document(
          requiredText(args.document, "document"),
          run.signal,
        )
        const header = [
          `Document ${oneLine(document.title)}`,
          `Id: ${document.id}`,
          `Link: ${document.url}`,
          `Place: ${documentLocation(document)}`,
          `Created: ${document.createdAt}${
            document.creator === null ? "" : ` by ${oneLine(document.creator.name)}`
          }`,
          `Updated: ${document.updatedAt}${
            document.updatedBy === null ? "" : ` by ${oneLine(document.updatedBy.name)}`
          }`,
          `Archived: ${document.archivedAt ?? "no"}${
            document.trashed === true ? " · in the trash" : ""
          }`,
        ].join("\n")
        const body = document.content ?? ""
        const offset = offsetOf(args.offset)
        const fitted = bodyOf(
          `Linear document ${document.title}`,
          body,
          offset,
          DOCUMENT_RESULT_CHARS - header.length - 1,
          "No content.",
          (next) => `call linear_get_document again with offset ${next}`,
        )
        return {
          text: `${header}\n${fitted.text}`,
          data: {
            document: documentData(document),
            text: { offset, shown: fitted.shown, total: body.length },
          },
        }
      },
    }),
  ]
}
