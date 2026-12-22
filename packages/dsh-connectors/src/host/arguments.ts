import {
  assertSupportedJsonSchema,
  type JsonSchemaNode,
  parameterSchemaSpecToJsonSchema,
  validateJsonSchemaValue,
} from "@deepseek-ai/dsh-tools"
import type { AnyConnectorDefinition, ConnectorTool } from "../contract"

export const ACCOUNT_ARGUMENT = "account"

export type ArgumentsCheck = (args: unknown) => readonly string[]

export interface CompiledArguments {
  readonly schema: JsonSchemaNode
  readonly check: ArgumentsCheck
}

function withAccount(schema: JsonSchemaNode): JsonSchemaNode {
  const node = schema as {
    readonly properties?: Readonly<Record<string, JsonSchemaNode>>
    readonly required?: readonly string[]
  }
  return {
    ...schema,
    properties: {
      [ACCOUNT_ARGUMENT]: {
        type: "string",
        description:
          "The account to act as, as the connector's accounts tool lists it. Pass its email (or its label).",
      },
      ...node.properties,
    },
    required: [ACCOUNT_ARGUMENT, ...(node.required ?? [])],
  } as JsonSchemaNode
}

export function compileArguments(
  definition: AnyConnectorDefinition,
  tool: ConnectorTool<unknown, unknown>,
): CompiledArguments {
  const { parameters, inputSchema } = tool
  if ((parameters === undefined) === (inputSchema === undefined)) {
    throw new Error("it needs exactly one of parameters and inputSchema")
  }
  let schema: JsonSchemaNode
  if (parameters !== undefined) {
    schema = parameterSchemaSpecToJsonSchema(parameters)
  } else {
    const candidate: unknown = inputSchema
    assertSupportedJsonSchema(candidate)
    if ((candidate as { type?: unknown }).type !== "object") {
      throw new Error('its inputSchema must have type "object"')
    }
    schema = candidate
  }
  const complete = definition.accounts === undefined ? schema : withAccount(schema)
  return {
    schema: complete,
    check: (args) => validateJsonSchemaValue(complete, args, "arguments"),
  }
}
