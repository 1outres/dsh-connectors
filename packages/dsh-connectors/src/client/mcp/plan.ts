import type { ConnectionView, Permission, TargetRef, TargetView } from "../../contract"
import { sameTarget } from "../../shared/entries"
import type { PageSubject } from "../../shared/hub-views"
import {
  isMcpToolViewUsable,
  type McpEntryView,
  type McpLoadRequest,
  type McpToolPermissions,
  type McpToolView,
} from "../../shared/mcp-views"

export interface LoadChoice {
  readonly value: string
  readonly label: string
}

export type LoadPlan =
  | { readonly place: "server"; readonly request: McpLoadRequest }
  | {
      readonly place: "account"
      readonly choices: readonly LoadChoice[]
      readonly chosen: string | undefined
      readonly request: McpLoadRequest | undefined
    }
  | {
      readonly place: "target"
      readonly choices: readonly LoadChoice[]
      readonly chosen: string | undefined
      readonly request: McpLoadRequest | undefined
    }

export interface LoadOptions {
  readonly subject: PageSubject
  readonly targets: readonly TargetView[]
  readonly connections: readonly ConnectionView[]
  readonly selected: readonly string[]
}

const targetKey = (target: TargetRef) => JSON.stringify([target.kind, target.id])

function pickOf(values: readonly string[], picked: string | undefined, preferred: string[]) {
  if (picked !== undefined && values.includes(picked)) return picked
  return preferred.find((value) => values.includes(value)) ?? values[0]
}

function accountPlan(view: McpEntryView, options: LoadOptions, picked: string | undefined) {
  const usable = options.connections.filter(
    (connection) => connection.provider === view.provider && connection.status === "active",
  )
  const choices = usable.map((connection) => ({ value: connection.id, label: connection.label }))
  const chosen = pickOf(
    choices.map((choice) => choice.value),
    picked,
    [...options.selected],
  )
  return {
    place: "account" as const,
    choices,
    chosen,
    request: chosen === undefined ? undefined : { connectionId: chosen },
  }
}

function targetPlan(options: LoadOptions, picked: string | undefined) {
  const { subject } = options
  const targets =
    subject.kind === "target"
      ? options.targets.filter((target) => sameTarget(target, subject.target))
      : options.targets.filter((target) => target.kind === subject.targetKind)
  const choices = targets.map((target) => ({ value: targetKey(target), label: target.title }))
  const chosen = pickOf(
    choices.map((choice) => choice.value),
    picked,
    [],
  )
  const target = targets.find((candidate) => targetKey(candidate) === chosen)
  return {
    place: "target" as const,
    choices,
    chosen,
    request: target === undefined ? undefined : { target: { kind: target.kind, id: target.id } },
  }
}

export function loadPlanOf(
  view: McpEntryView,
  options: LoadOptions,
  picked: string | undefined,
): LoadPlan {
  switch (view.load) {
    case "server":
      return { place: "server", request: {} }
    case "account":
      return accountPlan(view, options, picked)
    case "target":
      return targetPlan(options, picked)
  }
}

export type ToolChoices = Readonly<Record<string, Permission>>

export function initialChoices(tools: readonly McpToolView[]): ToolChoices {
  return Object.fromEntries(
    tools.filter(isMcpToolViewUsable).map((tool) => [tool.mcpName, tool.permission]),
  )
}

export function choicesKey(tools: readonly McpToolView[]): string {
  return tools
    .map((tool) => `${tool.mcpName}=${isMcpToolViewUsable(tool) ? tool.permission : "-"}`)
    .join("\n")
}

export function pinPermissionsOf(
  tools: readonly McpToolView[],
  choices: ToolChoices,
): McpToolPermissions {
  return Object.fromEntries(
    tools
      .filter(isMcpToolViewUsable)
      .map((tool) => [tool.mcpName, choices[tool.mcpName] ?? tool.permission]),
  )
}

export function toolsStageOf(view: McpEntryView): "load" | "review" | "active" | "changed" {
  switch (view.phase) {
    case "draft":
      return view.tools === undefined ? "load" : "review"
    case "active":
      return "active"
    case "changed":
      return "changed"
  }
}
