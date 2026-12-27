import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { json, oneLine } from "../../../mail/library"
import type { CloudflarePagesDeployment, CloudflarePagesProject } from "../cloudflare/answers"

export const PagesDeploymentFactsSchema = z.object({
  id: z.string(),
  environment: z.string().nullable(),
  createdAt: z.string().nullable(),
  status: z.string().nullable(),
  branch: z.string().nullable(),
  commitHash: z.string().nullable(),
  commitMessage: z.string().nullable(),
})

export type PagesDeploymentFacts = z.infer<typeof PagesDeploymentFactsSchema>

export const PagesDeploySnapshotSchema = z.object({
  project: z.string(),
  target: PagesDeploymentFactsSchema,
  production: PagesDeploymentFactsSchema.nullable(),
})

function stageData(stage: {
  readonly name?: string
  readonly status?: string
  readonly started_on?: string | null
  readonly ended_on?: string | null
}): ConnectorJson {
  return json({
    ...(stage.name === undefined ? {} : { name: stage.name }),
    ...(stage.status === undefined ? {} : { status: stage.status }),
    ...(stage.started_on === undefined ? {} : { startedAt: stage.started_on }),
    ...(stage.ended_on === undefined ? {} : { endedAt: stage.ended_on }),
  })
}

export function pagesDeploymentData(deployment: CloudflarePagesDeployment): ConnectorJson {
  return json({
    id: deployment.id,
    ...(deployment.short_id === undefined ? {} : { shortId: deployment.short_id }),
    ...(deployment.environment === undefined ? {} : { environment: deployment.environment }),
    ...(deployment.created_on === undefined ? {} : { createdAt: deployment.created_on }),
    ...(deployment.modified_on === undefined ? {} : { modifiedAt: deployment.modified_on }),
    ...(deployment.url === undefined ? {} : { url: deployment.url }),
    ...(deployment.aliases === undefined ? {} : { aliases: deployment.aliases }),
    ...(deployment.latest_stage === undefined
      ? {}
      : { latestStage: stageData(deployment.latest_stage) }),
    ...(deployment.stages === undefined ? {} : { stages: deployment.stages.map(stageData) }),
    ...(deployment.deployment_trigger === undefined
      ? {}
      : {
          trigger: json({
            ...(deployment.deployment_trigger.type === undefined
              ? {}
              : { type: deployment.deployment_trigger.type }),
            ...(deployment.deployment_trigger.metadata === undefined
              ? {}
              : {
                  metadata: {
                    ...(deployment.deployment_trigger.metadata.branch === undefined
                      ? {}
                      : { branch: deployment.deployment_trigger.metadata.branch }),
                    ...(deployment.deployment_trigger.metadata.commit_hash === undefined
                      ? {}
                      : { commitHash: deployment.deployment_trigger.metadata.commit_hash }),
                    ...(deployment.deployment_trigger.metadata.commit_message === undefined
                      ? {}
                      : { commitMessage: deployment.deployment_trigger.metadata.commit_message }),
                    ...(deployment.deployment_trigger.metadata.commit_dirty === undefined
                      ? {}
                      : { commitDirty: deployment.deployment_trigger.metadata.commit_dirty }),
                  },
                }),
          }),
        }),
    ...(deployment.is_skipped === undefined ? {} : { isSkipped: deployment.is_skipped }),
    ...(deployment.skip_reason === undefined ? {} : { skipReason: deployment.skip_reason }),
    ...(deployment.uses_functions === undefined
      ? {}
      : { usesFunctions: deployment.uses_functions }),
  })
}

export function pagesDeploymentFacts(deployment: CloudflarePagesDeployment): PagesDeploymentFacts {
  const trigger = deployment.deployment_trigger?.metadata
  return {
    id: deployment.id,
    environment: deployment.environment ?? null,
    createdAt: deployment.created_on ?? null,
    status: deployment.latest_stage?.status ?? null,
    branch: trigger?.branch ?? null,
    commitHash: trigger?.commit_hash ?? null,
    commitMessage: trigger?.commit_message ?? null,
  }
}

export function pagesDeploymentLine(deployment: CloudflarePagesDeployment): string {
  const trigger = deployment.deployment_trigger?.metadata
  const commit =
    trigger?.commit_hash === undefined || trigger?.commit_hash === null
      ? ""
      : ` · ${trigger.commit_hash.slice(0, 8)}`
  const branch =
    trigger?.branch === undefined || trigger?.branch === null ? "" : ` · ${trigger.branch}`
  const status = deployment.latest_stage?.status ?? "unknown"
  return `- ${deployment.id} · ${deployment.environment ?? "unknown environment"} · ${status}${branch}${commit}`
}

export function pagesDeploymentDetailLines(deployment: CloudflarePagesDeployment): string[] {
  const lines = [
    `- Id: ${deployment.id}`,
    `- Environment: ${deployment.environment ?? "unknown"}`,
    `- Status: ${deployment.latest_stage?.status ?? "unknown"}`,
    `- Created: ${deployment.created_on ?? "unknown"}`,
  ]
  if (deployment.url !== undefined) lines.push(`- URL: ${deployment.url}`)
  const trigger = deployment.deployment_trigger?.metadata
  if (trigger?.branch !== undefined && trigger.branch !== null)
    lines.push(`- Branch: ${trigger.branch}`)
  if (trigger?.commit_hash !== undefined && trigger.commit_hash !== null) {
    lines.push(`- Commit: ${trigger.commit_hash}`)
  }
  if (trigger?.commit_message !== undefined && trigger.commit_message !== null) {
    lines.push(`- Message: ${oneLine(trigger.commit_message)}`)
  }
  if (deployment.is_skipped !== undefined)
    lines.push(`- Skipped: ${deployment.is_skipped ? "yes" : "no"}`)
  if (deployment.skip_reason !== undefined && deployment.skip_reason !== null) {
    lines.push(`- Skip reason: ${oneLine(deployment.skip_reason)}`)
  }
  return lines
}

function buildConfigData(project: CloudflarePagesProject): ConnectorJson {
  const config = project.build_config
  if (config === undefined) return {}
  return json({
    ...(config.build_command === undefined ? {} : { buildCommand: config.build_command }),
    ...(config.destination_dir === undefined ? {} : { destinationDir: config.destination_dir }),
    ...(config.root_dir === undefined ? {} : { rootDir: config.root_dir }),
    ...(config.build_caching === undefined ? {} : { buildCaching: config.build_caching }),
  })
}

export function pagesProjectData(project: CloudflarePagesProject): ConnectorJson {
  return json({
    id: project.id,
    name: project.name,
    ...(project.subdomain === undefined ? {} : { subdomain: project.subdomain }),
    ...(project.production_branch === undefined
      ? {}
      : { productionBranch: project.production_branch }),
    ...(project.domains === undefined ? {} : { domains: project.domains }),
    ...(project.created_on === undefined ? {} : { createdAt: project.created_on }),
    ...(project.build_config === undefined ? {} : { buildConfig: buildConfigData(project) }),
    ...(project.uses_functions === undefined ? {} : { usesFunctions: project.uses_functions }),
    ...(project.framework === undefined ? {} : { framework: project.framework }),
    ...(project.framework_version === undefined
      ? {}
      : { frameworkVersion: project.framework_version }),
    ...(project.latest_deployment === undefined || project.latest_deployment === null
      ? {}
      : { latestDeployment: pagesDeploymentData(project.latest_deployment) }),
    ...(project.canonical_deployment === undefined || project.canonical_deployment === null
      ? {}
      : { canonicalDeployment: pagesDeploymentData(project.canonical_deployment) }),
  })
}

export function pagesProjectLine(project: CloudflarePagesProject): string {
  const subdomain = project.subdomain === undefined ? "" : ` · ${project.subdomain}`
  const branch =
    project.production_branch === undefined ? "" : ` · production ${project.production_branch}`
  return `- ${project.name}${subdomain}${branch} · id ${project.id}`
}

export function pagesProjectDetailLines(project: CloudflarePagesProject): string[] {
  const lines = [`- Name: ${project.name}`, `- Id: ${project.id}`]
  if (project.subdomain !== undefined) lines.push(`- Subdomain: ${project.subdomain}`)
  if (project.production_branch !== undefined) {
    lines.push(`- Production branch: ${project.production_branch}`)
  }
  if (project.domains !== undefined)
    lines.push(`- Domains: ${project.domains.join(", ") || "none"}`)
  if (project.created_on !== undefined) lines.push(`- Created: ${project.created_on}`)
  if (project.framework !== undefined) {
    lines.push(
      `- Framework: ${project.framework}${project.framework_version === undefined ? "" : ` ${project.framework_version}`}`,
    )
  }
  if (project.build_config !== undefined) {
    const config = project.build_config
    lines.push(`- Build command: ${config.build_command ?? "none"}`)
    lines.push(`- Destination directory: ${config.destination_dir ?? "none"}`)
    lines.push(`- Root directory: ${config.root_dir ?? "none"}`)
    lines.push(
      `- Build caching: ${config.build_caching === true ? "yes" : config.build_caching === false ? "no" : "unknown"}`,
    )
  }
  if (project.latest_deployment !== undefined && project.latest_deployment !== null) {
    lines.push(
      `- Latest deployment: ${project.latest_deployment.id} · ${project.latest_deployment.latest_stage?.status ?? "unknown"}`,
    )
  }
  if (project.canonical_deployment !== undefined && project.canonical_deployment !== null) {
    lines.push(
      `- Production deployment: ${project.canonical_deployment.id} · ${project.canonical_deployment.latest_stage?.status ?? "unknown"}`,
    )
  }
  return lines
}

export function pagesDeploymentFactsText(facts: PagesDeploymentFacts): string {
  const parts = [
    facts.id,
    facts.environment ?? "unknown environment",
    facts.status ?? "unknown status",
  ]
  if (facts.branch !== null) parts.push(facts.branch)
  if (facts.commitHash !== null) parts.push(facts.commitHash.slice(0, 8))
  if (facts.commitMessage !== null) parts.push(oneLine(facts.commitMessage))
  return parts.join(" · ")
}

export function pagesDeploymentFactsKey(facts: PagesDeploymentFacts): string {
  return JSON.stringify({ id: facts.id, status: facts.status, environment: facts.environment })
}
