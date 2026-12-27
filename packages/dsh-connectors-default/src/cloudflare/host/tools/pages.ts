import { bounded, oneLine } from "../../../mail/library"
import { accessOf } from "../access"
import type { CloudflarePagesDeployment } from "../cloudflare/answers"
import {
  accountIdOf,
  deploymentIdOf,
  pageOf,
  pagesEnvOf,
  perPageOf,
  projectNameOf,
} from "../model/ids"
import {
  type PagesDeploymentFacts,
  PagesDeploySnapshotSchema,
  pagesDeploymentData,
  pagesDeploymentDetailLines,
  pagesDeploymentFacts,
  pagesDeploymentFactsText,
  pagesDeploymentLine,
  pagesProjectData,
  pagesProjectDetailLines,
  pagesProjectLine,
} from "../model/pages"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  DETAIL_RESULT_CHARS,
  LIST_RESULT_CHARS,
  pageData,
  pageNote,
  untrustedText,
} from "../model/text"
import {
  ASK_PERMISSION,
  pageParameter,
  perPageParameter,
  READ_PERMISSION,
  tool,
  UNTRUSTED,
} from "./kit"

function pagesInputOf(args: {
  readonly account_id: string
  readonly project_name: string
  readonly deployment_id: string
}) {
  return {
    accountId: accountIdOf(args.account_id),
    project: projectNameOf(args.project_name),
    deploymentId: deploymentIdOf(args.deployment_id),
  }
}

function productionChanged(
  shown: PagesDeploymentFacts | null,
  current: PagesDeploymentFacts | null,
): boolean {
  return (shown?.id ?? null) !== (current?.id ?? null)
}

function deploymentFacts(project: {
  readonly canonical_deployment?: CloudflarePagesDeployment | null
}): PagesDeploymentFacts | null {
  const current = project.canonical_deployment
  if (current === undefined || current === null) return null
  return pagesDeploymentFacts(current)
}

function snapshotFields(
  shown: {
    readonly project: string
    readonly target: PagesDeploymentFacts
    readonly production: PagesDeploymentFacts | null
  },
  title: string,
  from: string,
  to: string,
) {
  return {
    title,
    fields: [
      { label: "Project", value: oneLine(shown.project) },
      {
        label: from,
        value: shown.production === null ? "none" : pagesDeploymentFactsText(shown.production),
      },
      { label: to, value: pagesDeploymentFactsText(shown.target) },
    ],
  }
}

export function pageTools() {
  return [
    tool({
      name: "list_pages_projects",
      description: `List the Cloudflare Pages projects in an account. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        page: pageParameter,
        per_page: perPageParameter(10, 10),
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Cloudflare Pages projects?",
        fields: [{ label: "Account", value: args.account_id }],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.pagesProjects(
          accountIdOf(args.account_id),
          { page: pageOf(args.page), perPage: perPageOf(args.per_page, 1, 10, 10) },
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Pages projects",
            result.items.map(pagesProjectLine),
            "No Pages projects.",
            pageNote(result.info, result.items.length),
          ),
          data: { projects: result.items.map(pagesProjectData), ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "get_pages_project",
      description: `Read one Cloudflare Pages project, its build settings and its latest deployments. Environment variables are not returned. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        project_name: { type: "string", required: true, description: "The Pages project name." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Cloudflare Pages project?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Project", value: args.project_name },
        ],
      }),
      async execute(args, run) {
        const project = await accessOf(run).client.pagesProject(
          accountIdOf(args.account_id),
          projectNameOf(args.project_name),
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Pages project",
            pagesProjectDetailLines(project),
            "The Pages project was not found.",
          ),
          data: pagesProjectData(project),
        }
      },
    }),
    tool({
      name: "list_pages_deployments",
      description: `List the deployments of a Cloudflare Pages project. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        project_name: { type: "string", required: true, description: "The Pages project name." },
        env: {
          type: "string",
          enum: ["production", "preview"],
          description: "Only one environment.",
        },
        page: pageParameter,
        per_page: perPageParameter(100, 20),
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List this Pages project's deployments?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Project", value: args.project_name },
        ],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.pagesDeployments(
          accountIdOf(args.account_id),
          projectNameOf(args.project_name),
          {
            page: pageOf(args.page),
            perPage: perPageOf(args.per_page, 1, 100, 20),
            ...(args.env === undefined ? {} : { env: pagesEnvOf(args.env) }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Pages deployments",
            result.items.map(pagesDeploymentLine),
            "No Pages deployments.",
            pageNote(result.info, result.items.length),
          ),
          data: { deployments: result.items.map(pagesDeploymentData), ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "get_pages_deployment_logs",
      description: `Read the build logs of a Cloudflare Pages deployment. Use offset and limit to read more lines. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        project_name: { type: "string", required: true, description: "The Pages project name." },
        deployment_id: { type: "string", required: true, description: "The deployment id." },
        offset: { type: "integer", description: "First log line to return; default 0." },
        limit: {
          type: "integer",
          description: "How many lines to return; 1 to 1000; default 200.",
        },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Pages deployment's logs?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Project", value: args.project_name },
          { label: "Deployment", value: args.deployment_id },
        ],
      }),
      async execute(args, run) {
        const logs = await accessOf(run).client.pagesLogs(
          accountIdOf(args.account_id),
          projectNameOf(args.project_name),
          deploymentIdOf(args.deployment_id),
          run.signal,
        )
        const offset = bounded(args.offset, 0, Number.MAX_SAFE_INTEGER, 0, "offset")
        const limit = bounded(args.limit, 1, 1000, 200, "limit")
        const total = logs.total ?? logs.data.length
        const selected = logs.data.slice(offset, offset + limit)
        const end = offset + selected.length
        const note =
          selected.length === 0
            ? "No log lines."
            : end < total
              ? `Shown lines ${offset + 1}-${end} of ${total}; call again with offset ${end} for more.`
              : `Shown lines ${offset + 1}-${end} of ${total}.`
        return {
          text: untrustedText(
            "Cloudflare Pages deployment logs",
            selected.map((line) => `${line.ts} ${line.line}`),
            "No log lines.",
            note,
          ),
          data: {
            offset,
            limit,
            total,
            ...(logs.includes_container_logs === undefined
              ? {}
              : { includesContainerLogs: logs.includes_container_logs }),
            lines: selected,
          },
        }
      },
    }),
    tool({
      name: "retry_pages_deployment",
      description: `Retry a previous Cloudflare Pages deployment. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        project_name: { type: "string", required: true, description: "The Pages project name." },
        deployment_id: { type: "string", required: true, description: "The deployment id." },
      },
      permission: ASK_PERMISSION,
      exclusive: "pages-deploy",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const input = pagesInputOf(args)
        const client = accessOf(run).client
        const [project, target] = await Promise.all([
          client.pagesProject(input.accountId, input.project, run.signal),
          client.pagesDeployment(input.accountId, input.project, input.deploymentId, run.signal),
        ])
        return snapshotJson(input.project, target, project.canonical_deployment)
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(PagesDeploySnapshotSchema, snapshot)
        const preview = snapshotFields(
          shown,
          "Retry this Pages deployment?",
          "Current production",
          "Retry",
        )
        if (shown.target.environment === "production") {
          preview.fields.push({
            label: "Note",
            value: "Retrying this production deployment changes the live site.",
          })
        }
        return preview
      },
      async recheck(args, run) {
        const shown = shownSnapshot(PagesDeploySnapshotSchema, run)
        const input = pagesInputOf(args)
        const client = accessOf(run).client
        const [project] = await Promise.all([
          client.pagesProject(input.accountId, input.project, run.signal),
          client.pagesDeployment(input.accountId, input.project, input.deploymentId, run.signal),
        ])
        if (
          shown.target.environment === "production" &&
          productionChanged(shown.production, deploymentFacts(project))
        ) {
          return {
            proceed: false,
            reason:
              "the production Pages deployment changed since it was shown for approval; read it again",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const input = pagesInputOf(args)
        const deployment = await accessOf(run).client.retryPagesDeployment(
          input.accountId,
          input.project,
          input.deploymentId,
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Pages deployment",
            pagesDeploymentDetailLines(deployment),
            "Nothing was retried.",
          ),
          data: pagesDeploymentData(deployment),
        }
      },
    }),
    tool({
      name: "rollback_pages_deployment",
      description: `Roll production back to an earlier successful Cloudflare Pages deployment. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        project_name: { type: "string", required: true, description: "The Pages project name." },
        deployment_id: {
          type: "string",
          required: true,
          description: "The deployment id to roll back to.",
        },
      },
      permission: ASK_PERMISSION,
      exclusive: "pages-deploy",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const input = pagesInputOf(args)
        const client = accessOf(run).client
        const [project, target] = await Promise.all([
          client.pagesProject(input.accountId, input.project, run.signal),
          client.pagesDeployment(input.accountId, input.project, input.deploymentId, run.signal),
        ])
        const facts = pagesDeploymentFacts(target)
        if (facts.environment !== "production" || facts.status !== "success") {
          throw new Error("only a successful production deployment can be used for rollback")
        }
        return snapshotJson(input.project, target, project.canonical_deployment)
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(PagesDeploySnapshotSchema, snapshot)
        return snapshotFields(shown, "Roll back production to this deployment?", "From", "To")
      },
      async recheck(args, run) {
        const shown = shownSnapshot(PagesDeploySnapshotSchema, run)
        const input = pagesInputOf(args)
        const client = accessOf(run).client
        const [project, target] = await Promise.all([
          client.pagesProject(input.accountId, input.project, run.signal),
          client.pagesDeployment(input.accountId, input.project, input.deploymentId, run.signal),
        ])
        const nowTarget = pagesDeploymentFacts(target)
        if (nowTarget.environment !== "production" || nowTarget.status !== "success") {
          return {
            proceed: false,
            reason: "the Pages deployment is no longer a successful production deployment",
          }
        }
        if (productionChanged(shown.production, deploymentFacts(project))) {
          return {
            proceed: false,
            reason:
              "the production Pages deployment changed since it was shown for approval; read it again",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const input = pagesInputOf(args)
        const deployment = await accessOf(run).client.rollbackPagesDeployment(
          input.accountId,
          input.project,
          input.deploymentId,
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Pages deployment",
            pagesDeploymentDetailLines(deployment),
            "Nothing was rolled back.",
          ),
          data: pagesDeploymentData(deployment),
        }
      },
    }),
  ] as const
}

function snapshotJson(
  project: string,
  target: Parameters<typeof pagesDeploymentFacts>[0],
  production: Parameters<typeof pagesDeploymentFacts>[0] | null | undefined,
) {
  return {
    project,
    target: pagesDeploymentFacts(target),
    production:
      production === undefined || production === null ? null : pagesDeploymentFacts(production),
  }
}
