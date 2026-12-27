import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../../mail/library"
import { accessOf, type GitHubAccess } from "../access"
import type { GitHubWorkflowRun } from "../github/answers"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import { positive } from "../model/text"
import {
  RepoFactsSchema,
  repoArgs,
  repoFactsOf,
  repoPreviewFields,
  repositoryParameter,
  sameAudience,
  type ToolContext,
  tool,
} from "./kit"

const RunFactsSchema = z
  .object({
    id: z.number().int(),
    name: z.string().nullable(),
    status: z.string(),
    conclusion: z.string().nullable(),
    headBranch: z.string().nullable(),
    headSha: z.string(),
    runAttempt: z.number().int().nullable(),
    event: z.string(),
    htmlUrl: z.string(),
  })
  .strip()

type RunFacts = z.infer<typeof RunFactsSchema>

const RunSnapshotSchema = z
  .object({
    repository: RepoFactsSchema,
    run: RunFactsSchema,
  })
  .strip()

function runFactsOf(run: GitHubWorkflowRun): RunFacts {
  return {
    id: run.id,
    name: run.name ?? null,
    status: run.status,
    conclusion: run.conclusion ?? null,
    headBranch: run.head_branch ?? null,
    headSha: run.head_sha,
    runAttempt: run.run_attempt ?? null,
    event: run.event,
    htmlUrl: run.html_url,
  }
}

export function actionTools(_context: ToolContext): ConnectorTool<GitHubAccess, undefined>[] {
  return [
    tool({
      name: "rerun_workflow",
      description:
        "Re-run a completed GitHub Actions workflow run, or only its failed jobs. Asks you first. This starts a new attempt that people watching the repository can see.",
      parameters: {
        repository: repositoryParameter,
        run_id: { type: "integer", required: true, description: "The workflow run id." },
        failed_only: { type: "boolean", description: "Only re-run the failed jobs." },
      },
      permission: { default: "ask" },
      snapshot: async (args, run) => {
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        const workflowRun = await access.client.workflowRun(
          owner,
          repo,
          positive(args.run_id, "run_id"),
          run.signal,
        )
        if (workflowRun.status !== "completed") {
          throw new Error(
            "this workflow run is not finished; wait for it to finish before re-running it",
          )
        }
        return {
          repository: repoFactsOf(repository),
          run: runFactsOf(workflowRun),
        }
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(RunSnapshotSchema, snapshot)
        return {
          title: "Re-run this GitHub Actions workflow?",
          fields: [
            ...repoPreviewFields(shown.repository),
            {
              label: "Run",
              value: `#${shown.run.id} ${oneLine(shown.run.name ?? "")} (${shown.run.status}${shown.run.conclusion === null ? "" : ` ${shown.run.conclusion}`})`,
            },
            { label: "Branch", value: shown.run.headBranch ?? "unknown" },
            { label: "Commit", value: shown.run.headSha },
            { label: "Attempt", value: String(shown.run.runAttempt ?? 1) },
            { label: "Range", value: args.failed_only === true ? "failed jobs only" : "all jobs" },
            {
              label: "Visible",
              value: "the new attempt is visible to people who can read the repository",
            },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(RunSnapshotSchema, run)
        const { owner, repo } = repoArgs(args.repository)
        const access = accessOf(run)
        const repository = await access.client.repository(owner, repo, run.signal)
        if (!sameAudience(shown.repository, repoFactsOf(repository))) {
          return {
            proceed: false as const,
            reason: "who can see this repository changed since it was shown for approval",
          }
        }
        const workflowRun = await access.client.workflowRun(
          owner,
          repo,
          positive(args.run_id, "run_id"),
          run.signal,
        )
        const facts = runFactsOf(workflowRun)
        if (
          facts.status !== "completed" ||
          facts.headSha !== shown.run.headSha ||
          facts.runAttempt !== shown.run.runAttempt
        ) {
          return {
            proceed: false as const,
            reason: "the workflow run changed since it was shown for approval; read it again",
          }
        }
        return { proceed: true }
      },
      async execute(args, run) {
        const { owner, repo } = repoArgs(args.repository)
        await accessOf(run).client.rerunWorkflow(
          owner,
          repo,
          positive(args.run_id, "run_id"),
          args.failed_only === true,
          run.signal,
        )
        return {
          text:
            args.failed_only === true
              ? `Re-running the failed jobs of workflow run #${args.run_id}.`
              : `Re-running workflow run #${args.run_id}.`,
          data: { runId: args.run_id, failedOnly: args.failed_only === true },
        }
      },
    }),
  ]
}
