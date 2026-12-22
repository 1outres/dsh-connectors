import { type AnyConnectorDefinition, CONNECTOR_ID } from "../contract"
import { settingsProblem } from "./settings"

export const TOOL_NAME = /^[a-z][a-z0-9_]*$/
export const MAX_TOOL_NAME = 64
export const RESERVED_TOOL_NAMES = ["accounts"] as const

export function connectorToolName(connectorId: string, tool: string): string {
  return `${connectorId}_${tool}`
}

export function definitionProblem(definition: AnyConnectorDefinition): string | undefined {
  if (typeof definition !== "object" || definition === null) {
    return "the connector definition is not an object"
  }
  if (typeof definition.id !== "string" || !CONNECTOR_ID.test(definition.id)) {
    return "the connector id must be lower-case letters, digits and _, starting with a letter, at most 32 characters"
  }
  const what = `connector "${definition.id}"`
  if (!Array.isArray(definition.tools)) return `${what} must list its tools`
  const names = new Set<string>()
  for (const tool of definition.tools) {
    if (typeof tool !== "object" || tool === null) return `${what} has a tool that is not an object`
    if (typeof tool.name !== "string" || !TOOL_NAME.test(tool.name)) {
      return `${what}: a tool name must be lower-case letters, digits and _, starting with a letter`
    }
    if (names.has(tool.name)) return `${what}: tool "${tool.name}" is declared twice`
    if ((RESERVED_TOOL_NAMES as readonly string[]).includes(tool.name)) {
      return `${what}: tool "${tool.name}" is reserved by the connector platform`
    }
    const name = connectorToolName(definition.id, tool.name)
    if (name.length > MAX_TOOL_NAME) {
      return `${what}: tool name "${name}" is longer than ${MAX_TOOL_NAME} characters`
    }
    names.add(tool.name)
  }
  if (definition.settings !== undefined) {
    const settings = settingsProblem(definition.settings)
    if (settings !== undefined) return `${what}: ${settings}`
  }
  const requires = definition.requires
  if (requires?.connectors !== undefined) {
    if (
      !Array.isArray(requires.connectors) ||
      requires.connectors.some((id) => typeof id !== "string")
    ) {
      return `${what}: requires.connectors must be a list of connector ids`
    }
    if (requires.connectors.includes(definition.id)) return `${what} requires itself`
  }
  return undefined
}
