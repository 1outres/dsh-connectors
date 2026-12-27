import type {
  ConnectorJson,
  ConnectorTool,
  Recheck,
  ToolResult,
} from "@loutres/dsh-connectors/contract"
import { json, oneLine } from "../../../mail/library"
import {
  accessOf,
  type ScrapboxAccess,
  type ScrapboxConnectorDeps,
  type ScrapboxRun,
} from "../access"
import {
  appendChanges,
  bodyLines,
  changeCounts,
  insertAfterChanges,
  newPageChanges,
  replaceBodyChanges,
  textLines,
} from "../model/changes"
import {
  appendBody,
  approvedOf,
  createBody,
  deletePageBody,
  insertBody,
  previewOfSnapshot,
  replaceBody,
  sameApprovedPreview,
  snapshotOf,
  type WriteAction,
  type WriteCounts,
  type WriteSnapshot,
} from "../model/snapshot"
import { pageUrl, sameTitle, titleOf } from "../model/titles"
import type { RawChange, ScrapboxPreview, ScrapboxSubmit } from "../scrapbox/answers"
import type { ScrapboxPage } from "../scrapbox/client"
import { ScrapboxError } from "../scrapbox/failure"
import { afterOf, projectOf, tool } from "./kit"

interface Plan {
  readonly action: WriteAction
  readonly project: string
  readonly title: string
  readonly pageId?: string
  readonly commitId?: string
  readonly changes: readonly RawChange[]
  readonly counts: WriteCounts
  readonly body: string
}

async function pageOf(
  access: ScrapboxAccess,
  project: string,
  title: string,
  signal: AbortSignal,
): Promise<ScrapboxPage> {
  const page = await access.client.page(project, title, signal)
  if (page === undefined) {
    throw new Error(`There is no page named "${title}" in project "${project}".`)
  }
  return page
}

async function planCreate(
  run: ScrapboxRun,
  args: { readonly project: string; readonly title: string; readonly body?: string },
  newLineId: () => string,
): Promise<Plan> {
  const access = accessOf(run)
  const project = projectOf(run, args.project)
  const title = titleOf(args.title)
  const found = await access.client.page(project, title, run.signal)
  if (found !== undefined && sameTitle(found.title, title)) {
    throw new Error(`A page named "${title}" already exists in project "${project}".`)
  }
  const lines = bodyLines(args.body)
  const changes = newPageChanges(title, lines, newLineId)
  return {
    action: "create",
    project,
    title,
    changes,
    counts: { added: 1 + lines.length, updated: 0, removed: 0 },
    body: createBody(changes),
  }
}

async function planAppend(
  run: ScrapboxRun,
  args: { readonly project: string; readonly title: string; readonly text: string },
  newLineId: () => string,
): Promise<Plan> {
  const access = accessOf(run)
  const project = projectOf(run, args.project)
  const title = titleOf(args.title)
  const page = await pageOf(access, project, title, run.signal)
  const changes = appendChanges(textLines(args.text), newLineId)
  return {
    action: "append",
    project,
    title: page.title,
    pageId: page.id,
    commitId: page.commitId,
    changes,
    counts: { added: changes.length, updated: 0, removed: 0 },
    body: appendBody(changes),
  }
}

async function planInsert(
  run: ScrapboxRun,
  args: {
    readonly project: string
    readonly title: string
    readonly after: number
    readonly text: string
  },
  newLineId: () => string,
): Promise<Plan> {
  const access = accessOf(run)
  const project = projectOf(run, args.project)
  const title = titleOf(args.title)
  const after = afterOf(args.after)
  const page = await pageOf(access, project, title, run.signal)
  const changes = insertAfterChanges(page.lines, after, textLines(args.text), newLineId)
  return {
    action: "insert",
    project,
    title: page.title,
    pageId: page.id,
    commitId: page.commitId,
    changes,
    counts: { added: changes.length, updated: 0, removed: 0 },
    body: insertBody(page.lines, after, changes),
  }
}

async function planReplace(
  run: ScrapboxRun,
  args: { readonly project: string; readonly title: string; readonly body: string },
  newLineId: () => string,
): Promise<Plan> {
  const access = accessOf(run)
  const project = projectOf(run, args.project)
  const title = titleOf(args.title)
  const page = await pageOf(access, project, title, run.signal)
  const changes = replaceBodyChanges(page.lines, bodyLines(args.body), newLineId)
  if (changes.length === 0) throw new Error("The page text is already what you asked for.")
  return {
    action: "replace",
    project,
    title: page.title,
    pageId: page.id,
    commitId: page.commitId,
    changes,
    counts: changeCounts(changes),
    body: replaceBody(page.lines, changes),
  }
}

async function planDelete(
  run: ScrapboxRun,
  args: { readonly project: string; readonly title: string },
): Promise<Plan> {
  const access = accessOf(run)
  const project = projectOf(run, args.project)
  const title = titleOf(args.title)
  const page = await pageOf(access, project, title, run.signal)
  const changes: readonly RawChange[] = [{ deleted: true }]
  return {
    action: "delete",
    project,
    title: page.title,
    pageId: page.id,
    commitId: page.commitId,
    changes,
    counts: { added: 0, updated: 0, removed: page.lines.length },
    body: deletePageBody(page.lines),
  }
}

async function previewWrite(run: ScrapboxRun, plan: Plan): Promise<ScrapboxPreview> {
  const access = accessOf(run)
  const preview = await access.client.preview(
    plan.project,
    {
      ...(plan.pageId === undefined ? {} : { pageId: plan.pageId }),
      changes: plan.changes,
    },
    run.signal,
  )
  const approved = approvedOf(preview)
  if (plan.action === "delete") {
    if (!approved.pageDelete) throw new Error("Cosense did not prepare to delete the page.")
    return preview
  }
  if (approved.pageDelete) {
    throw new Error("Cosense would delete the page instead of changing it.")
  }
  const page = approved.pagePreview
  if (page === undefined) throw new Error("Cosense did not return the page preview.")
  if (plan.action === "create") {
    if (page.persistent !== false) throw new Error("Cosense did not prepare a new page.")
    if (page.title !== plan.title) {
      throw new Error(
        `Cosense would create the page as "${page.title}" instead of "${plan.title}". Choose another title.`,
      )
    }
  } else {
    if (page.persistent === false) throw new Error("Cosense did not prepare to change the page.")
    if (page.commitId !== plan.commitId) {
      throw new Error("The page changed while preparing the change. Read it again.")
    }
    if (page.title !== plan.title) {
      throw new Error("The page title changed while preparing the change. Read it again.")
    }
  }
  return preview
}

function snapshotOfPlan(
  access: ScrapboxAccess,
  plan: Plan,
  preview: ScrapboxPreview,
): WriteSnapshot {
  return {
    version: 1,
    action: plan.action,
    project: plan.project,
    title: plan.title,
    url: pageUrl(access.server, plan.project, plan.title),
    ...(plan.pageId === undefined ? {} : { pageId: plan.pageId }),
    ...(plan.commitId === undefined ? {} : { commitId: plan.commitId }),
    changes: [...plan.changes],
    previewId: preview.previewId,
    expireAt: preview.expireAt,
    approved: approvedOf(preview),
    counts: plan.counts,
    body: plan.body,
  }
}

async function snapshotWrite(run: ScrapboxRun, plan: Plan): Promise<ConnectorJson> {
  const access = accessOf(run)
  return json(snapshotOfPlan(access, plan, await previewWrite(run, plan)))
}

function snapshotFromTrigger(run: ScrapboxRun): WriteSnapshot {
  const trigger = run.trigger
  if (trigger.kind !== "approval") throw new Error("the run has no approval")
  return snapshotOf(trigger.snapshot)
}

async function recheckWrite(run: ScrapboxRun): Promise<Recheck> {
  const snapshot = snapshotFromTrigger(run)
  const access = accessOf(run)
  const page = await access.client.page(snapshot.project, snapshot.title, run.signal)
  if (snapshot.action === "create") {
    if (page !== undefined && sameTitle(page.title, snapshot.title)) {
      return {
        proceed: false,
        reason: `A page named "${snapshot.title}" was created while the change waited. Read it again.`,
      }
    }
    return { proceed: true }
  }
  if (page === undefined) return { proceed: false, reason: "The page is gone. Read it again." }
  if (page.commitId !== snapshot.commitId) {
    return { proceed: false, reason: "The page changed while the change waited. Read it again." }
  }
  return { proceed: true }
}

async function renewPreview(run: ScrapboxRun, snapshot: WriteSnapshot): Promise<ScrapboxPreview> {
  const access = accessOf(run)
  const checkPage = async (): Promise<void> => {
    if (snapshot.action === "create") return
    const page = await access.client.page(snapshot.project, snapshot.title, run.signal)
    if (page === undefined) {
      throw new Error(
        "The page changed while the approval waited, so Cosense no longer has the approved preview. Ask the user to approve it again.",
      )
    }
    if (page.commitId !== snapshot.commitId) {
      throw new Error(
        "The page changed while the approval waited. The new preview differs from the one the user approved. Ask the user to approve it again.",
      )
    }
  }
  await checkPage()
  let preview: ScrapboxPreview
  try {
    preview = await access.client.preview(
      snapshot.project,
      {
        ...(snapshot.pageId === undefined ? {} : { pageId: snapshot.pageId }),
        changes: snapshot.changes,
      },
      run.signal,
    )
  } catch (error) {
    if (
      error instanceof ScrapboxError &&
      (error.failure.kind === "not-found" ||
        error.failure.kind === "not-fast-forward" ||
        error.failure.kind === "invalid-changes" ||
        error.failure.kind === "duplicate-title")
    ) {
      throw new Error(
        "The page changed while the approval waited, so Cosense no longer has the approved preview. Ask the user to approve it again.",
      )
    }
    throw error
  }
  await checkPage()
  if (!sameApprovedPreview(snapshot.approved, approvedOf(preview), snapshot.action)) {
    throw new Error(
      "The page changed while the approval waited. The new preview differs from the one the user approved. Ask the user to approve it again.",
    )
  }
  return preview
}

async function submitApproved(run: ScrapboxRun, snapshot: WriteSnapshot): Promise<ScrapboxSubmit> {
  const access = accessOf(run)
  try {
    return await access.client.submit(snapshot.project, snapshot.previewId, run.signal)
  } catch (error) {
    if (!(error instanceof ScrapboxError) || error.failure.kind !== "not-found") throw error
    const next = await renewPreview(run, snapshot)
    return await access.client.submit(snapshot.project, next.previewId, run.signal)
  }
}

function resultOf(
  run: ScrapboxRun,
  snapshot: WriteSnapshot,
  submitted: ScrapboxSubmit,
): ToolResult {
  const access = accessOf(run)
  const title = submitted.pageDeleted?.title ?? submitted.page?.title ?? snapshot.title
  const url = pageUrl(access.server, snapshot.project, title)
  const counts = snapshot.counts
  let text: string
  switch (snapshot.action) {
    case "create":
      text = `Created Cosense page "${oneLine(title)}": ${url}`
      break
    case "append":
      text = `Added ${counts.added} lines to Cosense page "${oneLine(title)}": ${url}`
      break
    case "insert":
      text = `Inserted ${counts.added} lines into Cosense page "${oneLine(title)}": ${url}`
      break
    case "replace":
      text = `Replaced the text of Cosense page "${oneLine(title)}": ${url}`
      break
    case "delete":
      text = `Deleted Cosense page "${oneLine(title)}".`
      break
  }
  if (title !== snapshot.title) text += `\nCosense used the title "${oneLine(title)}".`
  return {
    text,
    data: {
      action: snapshot.action,
      project: snapshot.project,
      title,
      url,
      commitId: submitted.commitId,
      lines: counts,
    },
  }
}

async function executeWrite(run: ScrapboxRun, plan: () => Promise<Plan>): Promise<ToolResult> {
  if (run.trigger.kind === "approval") {
    const snapshot = snapshotFromTrigger(run)
    const submitted = await submitApproved(run, snapshot)
    return resultOf(run, snapshot, submitted)
  }
  const next = await plan()
  const access = accessOf(run)
  const preview = await previewWrite(run, next)
  const snapshot = snapshotOfPlan(access, next, preview)
  const submitted = await access.client.submit(next.project, preview.previewId, run.signal)
  return resultOf(run, snapshot, submitted)
}

export function pageTools(deps: ScrapboxConnectorDeps): ConnectorTool<ScrapboxAccess, undefined>[] {
  return [
    tool({
      name: "create_page",
      description:
        "Create a new Cosense page with the title and optional body. The first line is the title. This asks the user first. Other people can see this change.",
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        title: { type: "string", required: true, description: "The new page title." },
        body: {
          type: "string",
          description: "The lines after the title. Separate lines with a newline.",
        },
      },
      permission: { default: "ask" },
      exclusive: "write",
      preview: (_args, snapshot) => previewOfSnapshot(snapshot),
      snapshot: async (args, run) =>
        snapshotWrite(run, await planCreate(run, args, deps.newLineId)),
      recheck: async (_args, run) => recheckWrite(run),
      execute: (args, run) => executeWrite(run, () => planCreate(run, args, deps.newLineId)),
    }),
    tool({
      name: "append_lines",
      description:
        "Add lines to the end of a Cosense page. This asks the user first. Other people can see this change.",
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        title: { type: "string", required: true, description: "The page title." },
        text: {
          type: "string",
          required: true,
          description: "The lines to add. Separate lines with a newline.",
        },
      },
      permission: { default: "ask" },
      exclusive: "write",
      preview: (_args, snapshot) => previewOfSnapshot(snapshot),
      snapshot: async (args, run) =>
        snapshotWrite(run, await planAppend(run, args, deps.newLineId)),
      recheck: async (_args, run) => recheckWrite(run),
      execute: (args, run) => executeWrite(run, () => planAppend(run, args, deps.newLineId)),
    }),
    tool({
      name: "insert_lines",
      description:
        "Insert lines into a Cosense page after a line. Line 1 is the title. This asks the user first. Other people can see this change.",
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        title: { type: "string", required: true, description: "The page title." },
        after: {
          type: "integer",
          required: true,
          description: "The line number after which to insert. Line 1 is the title.",
        },
        text: {
          type: "string",
          required: true,
          description: "The lines to insert. Separate lines with a newline.",
        },
      },
      permission: { default: "ask" },
      exclusive: "write",
      preview: (_args, snapshot) => previewOfSnapshot(snapshot),
      snapshot: async (args, run) =>
        snapshotWrite(run, await planInsert(run, args, deps.newLineId)),
      recheck: async (_args, run) => recheckWrite(run),
      execute: (args, run) => executeWrite(run, () => planInsert(run, args, deps.newLineId)),
    }),
    tool({
      name: "replace_page_text",
      description:
        "Replace all lines after the title of a Cosense page with the given body. An empty body clears the page but keeps the title. This asks the user first. Other people can see this change.",
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        title: { type: "string", required: true, description: "The page title." },
        body: {
          type: "string",
          required: true,
          description: "The new body, without the title. An empty body clears it.",
        },
      },
      permission: { default: "ask" },
      exclusive: "write",
      preview: (_args, snapshot) => previewOfSnapshot(snapshot),
      snapshot: async (args, run) =>
        snapshotWrite(run, await planReplace(run, args, deps.newLineId)),
      recheck: async (_args, run) => recheckWrite(run),
      execute: (args, run) => executeWrite(run, () => planReplace(run, args, deps.newLineId)),
    }),
    tool({
      name: "delete_page",
      description:
        "Delete a Cosense page. This cannot be undone. This asks the user first. Other people can see this change.",
      parameters: {
        project: { type: "string", required: true, description: "The Cosense project name." },
        title: { type: "string", required: true, description: "The page title." },
      },
      permission: { default: "ask" },
      exclusive: "write",
      preview: (_args, snapshot) => previewOfSnapshot(snapshot),
      snapshot: async (args, run) => snapshotWrite(run, await planDelete(run, args)),
      recheck: async (_args, run) => recheckWrite(run),
      execute: (args, run) => executeWrite(run, () => planDelete(run, args)),
    }),
  ]
}
