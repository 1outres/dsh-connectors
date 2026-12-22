import type { JsonSchemaNode } from "@deepseek-ai/dsh-tools"
import {
  type AnyConnectorDefinition,
  type ConnectorJson,
  type ConnectorRun,
  type ConnectorTool,
  DEFAULT_ASK_TTL_MS,
  DEFAULT_ASK_WAIT_MS,
  DEFAULT_RESULT_CHARS,
  type Recheck,
  type ToolResult,
} from "../contract"
import { connectorToolName } from "../shared/definition"
import { isConnectorJson } from "../shared/json"
import { ACCOUNT_ARGUMENT, type ArgumentsCheck, compileArguments } from "./arguments"

export interface CallArguments {
  readonly account?: string
  readonly own: ConnectorJson
}

export interface CompiledTool {
  readonly definition: AnyConnectorDefinition
  readonly tool: ConnectorTool<unknown, unknown>
  readonly name: string
  readonly connectorId: string
  readonly toolName: string
  readonly schema: JsonSchemaNode
  readonly check: ArgumentsCheck
  readonly waitMs: number
  readonly ttlMs: number
  readonly maxResultChars: number
  split(args: ConnectorJson): CallArguments
  snapshot(
    args: ConnectorJson,
    run: ConnectorRun<unknown, unknown>,
  ): Promise<ConnectorJson | undefined>
  preview(args: ConnectorJson, snapshot: ConnectorJson | undefined): unknown
  recheck(args: ConnectorJson, run: ConnectorRun<unknown, unknown>): Promise<Recheck>
  execute(args: ConnectorJson, run: ConnectorRun<unknown, unknown>): Promise<ToolResult>
}

const compiled = new WeakMap<object, CompiledTool>()

function compile(
  definition: AnyConnectorDefinition,
  tool: ConnectorTool<unknown, unknown>,
): CompiledTool {
  const compiledArguments = compileArguments(definition, tool)
  const accounts = definition.accounts !== undefined
  const name = connectorToolName(definition.id, tool.name)
  return {
    definition,
    tool,
    name,
    connectorId: definition.id,
    toolName: tool.name,
    schema: compiledArguments.schema,
    check: compiledArguments.check,
    waitMs: tool.ask?.waitMs ?? DEFAULT_ASK_WAIT_MS,
    ttlMs: tool.ask?.ttlMs ?? DEFAULT_ASK_TTL_MS,
    maxResultChars: tool.maxResultChars ?? DEFAULT_RESULT_CHARS,
    split(args) {
      if (!accounts || typeof args !== "object" || args === null || Array.isArray(args)) {
        return { own: args }
      }
      const { [ACCOUNT_ARGUMENT]: account, ...rest } = args as {
        readonly [key: string]: ConnectorJson
      }
      return typeof account === "string" ? { account, own: rest } : { own: rest }
    },
    async snapshot(args, run) {
      if (tool.snapshot === undefined) return undefined
      const snapshot: unknown = await tool.snapshot(this.split(args).own as never, run as never)
      if (!isConnectorJson(snapshot)) throw new Error("its snapshot is not JSON")
      const text = JSON.stringify(snapshot)
      if (text.length > this.maxResultChars) {
        throw new Error(`its snapshot is longer than ${this.maxResultChars} characters`)
      }
      return snapshot
    },
    preview(args, snapshot) {
      return tool.preview(this.split(args).own as never, snapshot)
    },
    async recheck(args, run) {
      if (tool.recheck === undefined) return { proceed: true }
      const verdict: unknown = await tool.recheck(this.split(args).own as never, run as never)
      const { proceed, reason } = verdict as { proceed?: unknown; reason?: unknown }
      if (proceed === true) return { proceed: true }
      return {
        proceed: false,
        reason: typeof reason === "string" ? reason : "the tool's recheck refused it",
      }
    },
    execute(args, run) {
      return tool.execute(this.split(args).own as never, run as never)
    },
  }
}

export function compiledTool(
  definition: AnyConnectorDefinition,
  tool: ConnectorTool<unknown, unknown>,
): CompiledTool {
  const cached = compiled.get(tool)
  if (cached !== undefined && cached.definition === definition) return cached
  const next = compile(definition, tool)
  compiled.set(tool, next)
  return next
}

export function compiledTools(definition: AnyConnectorDefinition): readonly CompiledTool[] {
  return definition.tools.map((tool) => compiledTool(definition, tool))
}

export function compiledToolNamed(
  definition: AnyConnectorDefinition,
  fullName: string,
): CompiledTool | undefined {
  return compiledTools(definition).find((tool) => tool.name === fullName)
}
