import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { json, oneLine } from "../../../mail/library"
import type {
  CloudflareWorker,
  CloudflareWorkerDeployment,
  CloudflareWorkerVersion,
} from "../cloudflare/answers"

export const WorkerVersionFactsSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  createdAt: z.string(),
  message: z.string().nullable(),
  compatibilityDate: z.string().nullable(),
})

export type WorkerVersionFacts = z.infer<typeof WorkerVersionFactsSchema>

export const WorkerDeploymentFactsSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  versions: z.array(z.object({ versionId: z.string(), percentage: z.number() })),
  authorEmail: z.string().nullable(),
})

export type WorkerDeploymentFacts = z.infer<typeof WorkerDeploymentFactsSchema>

export const WorkerDeploySnapshotSchema = z.object({
  worker: z.string(),
  current: WorkerDeploymentFactsSchema.nullable(),
  version: WorkerVersionFactsSchema,
})

export function workerData(worker: CloudflareWorker): ConnectorJson {
  return json({
    id: worker.id,
    name: worker.name,
    ...(worker.created_on === undefined ? {} : { createdAt: worker.created_on }),
    ...(worker.updated_on === undefined ? {} : { updatedAt: worker.updated_on }),
    ...(worker.deployed_on === undefined ? {} : { deployedAt: worker.deployed_on }),
    ...(worker.logpush === undefined ? {} : { logpush: worker.logpush }),
    ...(worker.observability === undefined ? {} : { observability: worker.observability }),
    ...(worker.tags === undefined ? {} : { tags: worker.tags }),
    ...(worker.tail_consumers === undefined ? {} : { tailConsumers: worker.tail_consumers }),
    ...(worker.subdomain === undefined ? {} : { subdomain: worker.subdomain }),
    ...(worker.references === undefined ? {} : { references: worker.references }),
  })
}

export function workerLine(worker: CloudflareWorker): string {
  const updated = worker.updated_on === undefined ? "unknown" : worker.updated_on
  const deployed =
    worker.deployed_on === undefined || worker.deployed_on === null ? "never" : worker.deployed_on
  return `- ${worker.name} · id ${worker.id} · updated ${updated} · deployed ${deployed}`
}

export function workerDetailLines(worker: CloudflareWorker): string[] {
  const lines = [`- Name: ${worker.name}`, `- Id: ${worker.id}`]
  if (worker.created_on !== undefined) lines.push(`- Created: ${worker.created_on}`)
  if (worker.updated_on !== undefined) lines.push(`- Updated: ${worker.updated_on}`)
  if (worker.deployed_on !== undefined) lines.push(`- Deployed: ${worker.deployed_on ?? "never"}`)
  if (worker.logpush !== undefined) lines.push(`- Logpush: ${worker.logpush ? "yes" : "no"}`)
  if (worker.observability !== undefined) {
    lines.push(`- Observability: ${oneLine(JSON.stringify(worker.observability))}`)
  }
  if (worker.tags !== undefined)
    lines.push(`- Tags: ${worker.tags.length === 0 ? "none" : worker.tags.join(", ")}`)
  if (worker.subdomain?.url !== undefined) lines.push(`- Subdomain: ${worker.subdomain.url}`)
  if (worker.tail_consumers !== undefined)
    lines.push(`- Tail consumers: ${worker.tail_consumers.length}`)
  if (worker.references !== undefined) {
    lines.push(`- References: ${oneLine(JSON.stringify(worker.references))}`)
  }
  return lines
}

export function workerVersionFacts(version: CloudflareWorkerVersion): WorkerVersionFacts {
  return {
    id: version.id,
    number: version.number,
    createdAt: version.created_on,
    message: version.annotations?.["workers/message"] ?? null,
    compatibilityDate: version.compatibility_date ?? null,
  }
}

export function workerVersionData(version: CloudflareWorkerVersion): ConnectorJson {
  return json({
    id: version.id,
    number: version.number,
    createdAt: version.created_on,
    ...(version.annotations === undefined ? {} : { annotations: version.annotations }),
    ...(version.compatibility_date === undefined
      ? {}
      : { compatibilityDate: version.compatibility_date }),
    ...(version.compatibility_flags === undefined
      ? {}
      : { compatibilityFlags: version.compatibility_flags }),
    ...(version.limits === undefined ? {} : { limits: version.limits }),
    ...(version.bindings === undefined ? {} : { bindings: version.bindings }),
    ...(version.urls === undefined ? {} : { urls: version.urls }),
    ...(version.main_module === undefined ? {} : { mainModule: version.main_module }),
    ...(version.source === undefined ? {} : { source: version.source }),
  })
}

function bindingDetails(binding: Record<string, unknown>): string {
  const parts: string[] = []
  for (const [key, value] of Object.entries(binding)) {
    if (key === "name" || key === "type") continue
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean")
      continue
    const text = oneLine(String(value))
    parts.push(`${key}=${text.length > 120 ? `${text.slice(0, 117)}...` : text}`)
  }
  return parts.length === 0 ? "" : ` (${parts.join(", ")})`
}

export function workerVersionLine(version: CloudflareWorkerVersion): string {
  const message = version.annotations?.["workers/message"]
  return `- Version ${version.number} · id ${version.id} · created ${version.created_on}${message === undefined ? "" : ` · ${oneLine(message)}`}`
}

export function workerVersionDetailLines(version: CloudflareWorkerVersion): string[] {
  const lines = [
    `- Version: ${version.number}`,
    `- Id: ${version.id}`,
    `- Created: ${version.created_on}`,
  ]
  const message = version.annotations?.["workers/message"]
  if (message !== undefined) lines.push(`- Message: ${oneLine(message)}`)
  if (version.compatibility_date !== undefined)
    lines.push(`- Compatibility date: ${version.compatibility_date}`)
  if (version.compatibility_flags !== undefined) {
    lines.push(`- Compatibility flags: ${version.compatibility_flags.join(", ") || "none"}`)
  }
  if (version.limits !== undefined)
    lines.push(`- Limits: ${oneLine(JSON.stringify(version.limits))}`)
  if (version.bindings !== undefined) {
    if (version.bindings.length === 0) lines.push("- Bindings: none")
    else {
      for (const binding of version.bindings) {
        const name = typeof binding.name === "string" ? binding.name : "unknown"
        const type = typeof binding.type === "string" ? binding.type : "unknown"
        lines.push(`- Binding: ${name} (${type})${bindingDetails(binding)}`)
      }
    }
  }
  if (version.urls !== undefined) lines.push(`- URLs: ${version.urls.join(", ") || "none"}`)
  if (version.main_module !== undefined) lines.push(`- Main module: ${version.main_module}`)
  if (version.source !== undefined) lines.push(`- Source: ${version.source}`)
  return lines
}

export function workerDeploymentFacts(
  deployment: CloudflareWorkerDeployment,
): WorkerDeploymentFacts {
  return {
    id: deployment.id,
    createdAt: deployment.created_on,
    versions: deployment.versions.map((version) => ({
      versionId: version.version_id,
      percentage: version.percentage,
    })),
    authorEmail: deployment.author_email ?? null,
  }
}

export function workerDeploymentData(deployment: CloudflareWorkerDeployment): ConnectorJson {
  return json({
    id: deployment.id,
    createdAt: deployment.created_on,
    ...(deployment.source === undefined ? {} : { source: deployment.source }),
    ...(deployment.strategy === undefined ? {} : { strategy: deployment.strategy }),
    versions: deployment.versions.map((version) => ({
      versionId: version.version_id,
      percentage: version.percentage,
    })),
    ...(deployment.annotations === undefined ? {} : { annotations: deployment.annotations }),
    ...(deployment.author_email === undefined ? {} : { authorEmail: deployment.author_email }),
  })
}

export function deploymentVersionsText(
  versions: readonly { versionId: string; percentage: number }[],
): string {
  return versions.map((version) => `${version.versionId} (${version.percentage}%)`).join(", ")
}

export function workerDeploymentLine(deployment: CloudflareWorkerDeployment): string {
  const versions = deployment.versions
    .map((version) => `${version.version_id.slice(0, 8)}… ${version.percentage}%`)
    .join(", ")
  const author = deployment.author_email === undefined ? "" : ` · ${deployment.author_email}`
  return `- Deployment ${deployment.id} · ${deployment.created_on} · ${versions}${author}`
}

export function workerDeploymentLines(deployment: CloudflareWorkerDeployment): string[] {
  const lines = [
    `- Deployment: ${deployment.id}`,
    `- Created: ${deployment.created_on}`,
    `- Versions: ${deploymentVersionsText(
      deployment.versions.map((version) => ({
        versionId: version.version_id,
        percentage: version.percentage,
      })),
    )}`,
  ]
  if (deployment.source !== undefined) lines.push(`- Source: ${deployment.source}`)
  if (deployment.strategy !== undefined) lines.push(`- Strategy: ${deployment.strategy}`)
  if (deployment.author_email !== undefined) lines.push(`- Author: ${deployment.author_email}`)
  if (deployment.annotations !== undefined) {
    const message = deployment.annotations["workers/message"]
    if (message !== undefined) lines.push(`- Message: ${oneLine(message)}`)
  }
  return lines
}

export function workerDeploymentKey(facts: WorkerDeploymentFacts): string {
  return JSON.stringify({ id: facts.id, versions: facts.versions })
}
