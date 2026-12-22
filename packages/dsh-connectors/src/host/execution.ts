import type { ConnectorJson, ConnectorTrigger, ToolOutcome, ToolResult } from "../contract"
import { boundedData, boundedText } from "../shared/execution"
import { isConnectorJson } from "../shared/json"
import type { PreparedRun } from "./run"
import type { CompiledTool } from "./tools"

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function imageProblem(images: unknown, admitted: ReadonlySet<string>): string | undefined {
  if (images === undefined) return undefined
  if (!Array.isArray(images)) return "the tool's result images are not a list"
  for (const image of images) {
    if (typeof image !== "object" || image === null) {
      return "the tool's result has an image that is not an admitted image"
    }
    const id = (image as { readonly id?: unknown }).id
    if (typeof id !== "string" || !admitted.has(id)) {
      return "the result holds an image not admitted in this run"
    }
  }
  return undefined
}

function outputOf(tool: CompiledTool, result: unknown, prepared: PreparedRun): ToolResult | string {
  if (typeof result !== "object" || result === null || Array.isArray(result)) {
    return "the tool returned something that is not a result object"
  }
  const { text, data, images, ...rest } = result as Record<string, unknown>
  if (Object.keys(rest).length > 0) {
    return `the tool's result has unknown fields: ${Object.keys(rest).join(", ")}`
  }
  if (text !== undefined && typeof text !== "string") return "the tool's result text is not text"
  if (data !== undefined && !isConnectorJson(data)) return "the tool's result data is not JSON"
  const problem = imageProblem(images, prepared.admittedImages)
  if (problem !== undefined) return problem
  return {
    ...(text === undefined ? {} : { text: boundedText(text, tool.maxResultChars) }),
    ...(data === undefined ? {} : { data: boundedData(data, tool.maxResultChars) }),
    ...(images === undefined ? {} : { images: images as ToolResult["images"] }),
  }
}

export async function takeSnapshot(
  tool: CompiledTool,
  args: ConnectorJson,
  prepared: PreparedRun,
): Promise<ConnectorJson | undefined> {
  return tool.snapshot(args, prepared.run)
}

export async function executeTool(
  tool: CompiledTool,
  args: ConnectorJson,
  trigger: ConnectorTrigger,
  prepared: PreparedRun,
): Promise<ToolOutcome> {
  try {
    if (trigger.kind === "approval") {
      const verdict = await tool.recheck(args, prepared.run)
      if (!verdict.proceed) return { kind: "refused", reason: verdict.reason }
    }
    const result = await tool.execute(args, prepared.run)
    const output = outputOf(tool, result, prepared)
    return typeof output === "string"
      ? { kind: "refused", reason: output }
      : { kind: "result", result: output }
  } catch (error) {
    return { kind: "refused", reason: messageOf(error) }
  }
}
