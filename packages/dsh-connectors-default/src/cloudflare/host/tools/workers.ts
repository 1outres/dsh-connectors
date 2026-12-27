import { json, oneLine } from "../../../mail/library"
import { accessOf } from "../access"
import { accountIdOf, pageOf, perPageOf, textOf, versionIdOf, workerNameOf } from "../model/ids"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  DETAIL_RESULT_CHARS,
  LIST_RESULT_CHARS,
  pageData,
  pageNote,
  untrustedText,
} from "../model/text"
import {
  deploymentVersionsText,
  WorkerDeploySnapshotSchema,
  workerData,
  workerDeploymentData,
  workerDeploymentFacts,
  workerDeploymentKey,
  workerDeploymentLine,
  workerDeploymentLines,
  workerDetailLines,
  workerLine,
  workerVersionData,
  workerVersionDetailLines,
  workerVersionFacts,
  workerVersionLine,
} from "../model/workers"
import {
  ASK_PERMISSION,
  pageParameter,
  perPageParameter,
  READ_PERMISSION,
  tool,
  UNTRUSTED,
} from "./kit"

const ORDER_BY = ["deployed_on", "updated_on", "created_on", "name"] as const

function deployInputOf(args: {
  readonly account_id: string
  readonly worker: string
  readonly version_id: string
  readonly message?: string
}) {
  return {
    accountId: accountIdOf(args.account_id),
    worker: workerNameOf(args.worker),
    versionId: versionIdOf(args.version_id),
    message: args.message === undefined ? undefined : textOf(args.message, "message", 1000),
  }
}

export function workerTools() {
  return [
    tool({
      name: "list_workers",
      description: `List the Workers in a Cloudflare account. Returns each Worker's id, name and dates. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        page: pageParameter,
        per_page: perPageParameter(100, 20),
        order_by: {
          type: "string",
          enum: [...ORDER_BY],
          description: "A field to sort Workers by.",
        },
        order: { type: "string", enum: ["asc", "desc"], description: "Sort direction." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Cloudflare Workers?",
        fields: [{ label: "Account", value: args.account_id }],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.workers(
          accountIdOf(args.account_id),
          {
            page: pageOf(args.page),
            perPage: perPageOf(args.per_page, 1, 100, 20),
            ...(args.order_by === undefined ? {} : { orderBy: args.order_by }),
            ...(args.order === undefined ? {} : { order: args.order }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Workers",
            result.items.map(workerLine),
            "No Workers.",
            pageNote(result.info, result.items.length),
          ),
          data: { workers: result.items.map(workerData), ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "get_worker",
      description: `Read a Worker's settings and the bindings and runtime settings of its latest uploaded version. The latest uploaded version is not always the version that is serving traffic; use list_worker_deployments to see the serving version. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        worker: { type: "string", required: true, description: "The Worker name." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Cloudflare Worker?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Worker", value: args.worker },
        ],
      }),
      async execute(args, run) {
        const client = accessOf(run).client
        const accountId = accountIdOf(args.account_id)
        const worker = workerNameOf(args.worker)
        const [found, version] = await Promise.all([
          client.worker(accountId, worker, run.signal),
          client.workerLatestVersion(accountId, worker, run.signal),
        ])
        return {
          text: untrustedText(
            "Cloudflare Worker",
            [
              ...workerDetailLines(found),
              "",
              "Latest uploaded version:",
              ...workerVersionDetailLines(version),
            ],
            "The Worker was not found.",
          ),
          data: { worker: workerData(found), version: workerVersionData(version) },
        }
      },
    }),
    tool({
      name: "list_worker_versions",
      description: `List the versions of a Worker. Returns each version's id, number, annotations, compatibility settings and bindings. Script code is not returned. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        worker: { type: "string", required: true, description: "The Worker name." },
        page: pageParameter,
        per_page: perPageParameter(100, 20),
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List this Worker's versions?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Worker", value: args.worker },
        ],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.workerVersions(
          accountIdOf(args.account_id),
          workerNameOf(args.worker),
          { page: pageOf(args.page), perPage: perPageOf(args.per_page, 1, 100, 20) },
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Worker versions",
            result.items.map(workerVersionLine),
            "No versions.",
            pageNote(result.info, result.items.length),
          ),
          data: { versions: result.items.map(workerVersionData), ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "list_worker_deployments",
      description: `List the deployments of a Worker. The first deployment serves traffic. Returns each deployment's id, date, version ids and traffic percentages. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        worker: { type: "string", required: true, description: "The Worker name." },
        page: pageParameter,
        per_page: perPageParameter(100, 20),
        since: { type: "string", description: "Only deployments created at or after this time." },
        until: { type: "string", description: "Only deployments created at or before this time." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List this Worker's deployments?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Worker", value: args.worker },
        ],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.workerDeployments(
          accountIdOf(args.account_id),
          workerNameOf(args.worker),
          {
            page: pageOf(args.page),
            perPage: perPageOf(args.per_page, 1, 100, 20),
            ...(args.since === undefined ? {} : { since: textOf(args.since, "since", 64) }),
            ...(args.until === undefined ? {} : { until: textOf(args.until, "until", 64) }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Worker deployments",
            result.items.map(workerDeploymentLine),
            "No deployments.",
            pageNote(result.info, result.items.length),
          ),
          data: { deployments: result.items.map(workerDeploymentData), ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "deploy_worker_version",
      description: `Deploy one version of a Worker to 100% of its traffic. To roll back, deploy a version id from an earlier deployment. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        worker: { type: "string", required: true, description: "The Worker name." },
        version_id: { type: "string", required: true, description: "The version id to deploy." },
        message: {
          type: "string",
          description: "A message about this deployment, at most 1000 characters.",
        },
      },
      permission: ASK_PERMISSION,
      exclusive: "worker-deploy",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const input = deployInputOf(args)
        const client = accessOf(run).client
        const [deployments, version] = await Promise.all([
          client.workerDeployments(
            input.accountId,
            input.worker,
            { page: 1, perPage: 1 },
            run.signal,
          ),
          client.workerVersion(input.accountId, input.worker, input.versionId, run.signal),
        ])
        const current = deployments.items[0]
        return json({
          worker: input.worker,
          current: current === undefined ? null : workerDeploymentFacts(current),
          version: workerVersionFacts(version),
        })
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(WorkerDeploySnapshotSchema, snapshot)
        const fields = [
          { label: "Worker", value: oneLine(shown.worker) },
          { label: "Version", value: `${shown.version.number} (${shown.version.id})` },
          {
            label: "Current",
            value: shown.current === null ? "none" : deploymentVersionsText(shown.current.versions),
          },
          { label: "New traffic", value: `${shown.version.id} (100%)` },
        ]
        if (args.message !== undefined)
          fields.push({ label: "Message", value: oneLine(args.message) })
        return { title: "Deploy this Worker version?", fields }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(WorkerDeploySnapshotSchema, run)
        const input = deployInputOf(args)
        const deployments = await accessOf(run).client.workerDeployments(
          input.accountId,
          input.worker,
          { page: 1, perPage: 1 },
          run.signal,
        )
        const current = deployments.items[0]
        const now =
          current === undefined ? null : workerDeploymentKey(workerDeploymentFacts(current))
        const before = shown.current === null ? null : workerDeploymentKey(shown.current)
        return before === now
          ? { proceed: true }
          : {
              proceed: false,
              reason:
                "the latest Worker deployment changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const input = deployInputOf(args)
        const body = json({
          strategy: "percentage",
          versions: [{ version_id: input.versionId, percentage: 100 }],
          ...(input.message === undefined
            ? {}
            : { annotations: { "workers/message": input.message } }),
        })
        const deployment = await accessOf(run).client.createWorkerDeployment(
          input.accountId,
          input.worker,
          body,
          run.signal,
        )
        return {
          text: untrustedText(
            "Cloudflare Worker deployment",
            workerDeploymentLines(deployment),
            "Nothing was deployed.",
          ),
          data: workerDeploymentData(deployment),
        }
      },
    }),
  ] as const
}
