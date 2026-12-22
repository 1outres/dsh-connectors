import { assertSupportedJsonSchema } from "@deepseek-ai/dsh-tools"
import type { McpToolSchema } from "../shared/mcp-tools"

export type SchemaNode = { readonly [keyword: string]: unknown }

const TEXT = new Set(["description", "title"])
const ANNOTATIONS = new Set(["description", "title", "default", "examples"])
const KEPT = new Set(["type", "properties", "required", "enum", "const", "items"])

const TYPE_NAMES = ["object", "array", "string", "number", "integer", "boolean", "null"] as const

type TypeName = (typeof TYPE_NAMES)[number]

const SCALAR_TYPES: readonly TypeName[] = ["string", "number", "integer", "boolean", "null"]

const OBJECT_KEYWORDS = [
  "properties",
  "required",
  "additionalProperties",
  "propertyNames",
  "minProperties",
  "maxProperties",
  "dependentRequired",
] as const

const ARRAY_KEYWORDS = [
  "items",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minContains",
  "maxContains",
] as const

const NUMBER_KEYWORDS = [
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
] as const

const STRING_KEYWORDS = ["minLength", "maxLength", "pattern", "format"] as const

const KEYWORDS_OF_TYPE: Readonly<Record<TypeName, readonly string[]>> = {
  object: OBJECT_KEYWORDS,
  array: ARRAY_KEYWORDS,
  number: NUMBER_KEYWORDS,
  integer: NUMBER_KEYWORDS,
  string: STRING_KEYWORDS,
  boolean: [],
  null: [],
}

const isNode = (value: unknown): value is SchemaNode =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isScalar = (type: TypeName): boolean => SCALAR_TYPES.includes(type)

const described = (node: SchemaNode, notes: readonly string[]) => {
  if (notes.length === 0) return node
  const note = notes.join("; ")
  return {
    ...node,
    description:
      typeof node.description === "string" && node.description !== ""
        ? `${node.description} (${note})`
        : `(${note})`,
  }
}

function keywordText(value: unknown, path: string, key: string): string {
  if (typeof value !== "string") throw new Error(`${path}.${key} is not text`)
  return value
}

function keywordNumber(value: unknown, path: string, key: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${path}.${key} is not a number`)
  }
  return value
}

function keywordCount(value: unknown, path: string, key: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${path}.${key} is not a non-negative integer`)
  }
  return value
}

function keywordBoolean(value: unknown, path: string, key: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${path}.${key} is not a boolean`)
  return value
}

function dependentRequiredNotes(value: unknown, path: string, key: string): readonly string[] {
  if (!isNode(value)) throw new Error(`${path}.${key} is not an object of name lists`)
  const notes: string[] = []
  for (const [name, needs] of Object.entries(value)) {
    if (!Array.isArray(needs) || needs.some((need) => typeof need !== "string")) {
      throw new Error(`${path}.${key} is not an object of name lists`)
    }
    if (needs.length > 0) {
      notes.push(`when ${name} is present, also required: ${needs.join(", ")}`)
    }
  }
  return notes
}

function constraintNotes(key: string, value: unknown, path: string): readonly string[] | undefined {
  switch (key) {
    case "minimum":
      return [`at least ${String(keywordNumber(value, path, key))}`]
    case "maximum": {
      const limit = keywordNumber(value, path, key)
      return limit === Number.MAX_SAFE_INTEGER ? [] : [`at most ${String(limit)}`]
    }
    case "exclusiveMinimum":
      return [`more than ${String(keywordNumber(value, path, key))}`]
    case "exclusiveMaximum":
      return [`less than ${String(keywordNumber(value, path, key))}`]
    case "multipleOf": {
      const factor = keywordNumber(value, path, key)
      if (factor <= 0) throw new Error(`${path}.${key} is not a positive number`)
      return [`a multiple of ${String(factor)}`]
    }
    case "minLength":
      return [`at least ${String(keywordCount(value, path, key))} characters`]
    case "maxLength":
      return [`at most ${String(keywordCount(value, path, key))} characters`]
    case "pattern":
      return [`matching ${keywordText(value, path, key)}`]
    case "format":
      return [`format ${keywordText(value, path, key)}`]
    case "minItems":
      return [`at least ${String(keywordCount(value, path, key))} items`]
    case "maxItems":
      return [`at most ${String(keywordCount(value, path, key))} items`]
    case "uniqueItems":
      return keywordBoolean(value, path, key) ? ["unique items"] : []
    case "minContains":
      return [`at least ${String(keywordCount(value, path, key))} matching items`]
    case "maxContains":
      return [`at most ${String(keywordCount(value, path, key))} matching items`]
    case "minProperties":
      return [`at least ${String(keywordCount(value, path, key))} properties`]
    case "maxProperties":
      return [`at most ${String(keywordCount(value, path, key))} properties`]
    case "dependentRequired":
      return dependentRequiredNotes(value, path, key)
    default:
      return undefined
  }
}

function convert(node: unknown, path: string): SchemaNode {
  if (!isNode(node)) throw new Error(`${path} is not a schema object`)
  if (Array.isArray(node.type)) return convertTypeList(node, path)
  const out: Record<string, unknown> = {}
  const notes: string[] = []
  for (const [key, value] of Object.entries(node)) {
    if (key === "$schema" || key.startsWith("x-")) continue
    if (TEXT.has(key)) {
      if (typeof value !== "string") throw new Error(`${path}.${key} is not text`)
      out[key] = value
    } else if (key === "required") {
      if (!Array.isArray(value) || value.some((name) => typeof name !== "string")) {
        throw new Error(`${path}.required is not a list of names`)
      }
      out.required = value
    } else if (ANNOTATIONS.has(key) || key === "type" || key === "enum" || key === "const") {
      out[key] = value
    } else if (key === "properties") {
      if (!isNode(value)) throw new Error(`${path}.properties is not an object`)
      out.properties = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [
          name,
          convert(child, `${path}.properties.${name}`),
        ]),
      )
    } else if (key === "items") {
      out.items = convert(value, `${path}.items`)
    } else if (key === "anyOf") {
      out.oneOf = exclusiveBranches(value, path)
    } else if (key === "additionalProperties") {
      if (typeof value === "boolean") out.additionalProperties = value
      else notes.push(`every value: ${valueType(value, path)}`)
    } else if (key === "propertyNames") {
      if (!isNode(value) || value.type !== "string" || Object.keys(value).length !== 1) {
        throw new Error(`${path}.propertyNames is more than "any string"`)
      }
    } else {
      const keywordNotes = constraintNotes(key, value, path)
      if (keywordNotes === undefined) {
        throw new Error(`${path}.${key} is a keyword the conversion does not know`)
      }
      notes.push(...keywordNotes)
    }
  }
  for (const key of Object.keys(out)) {
    if (
      !KEPT.has(key) &&
      !ANNOTATIONS.has(key) &&
      key !== "oneOf" &&
      key !== "additionalProperties"
    ) {
      throw new Error(`${path}.${key} was kept by mistake`)
    }
  }
  return described(out, notes)
}

function convertTypeList(node: SchemaNode, path: string): SchemaNode {
  if (Object.hasOwn(node, "anyOf")) {
    throw new Error(`${path} has both a type list and anyOf`)
  }
  const types = typeNames(node.type, path)
  const [only] = types
  if (types.length === 1 && only !== undefined) return convert({ ...node, type: only }, path)
  const annotations = annotationsOf(node, path)
  const parts = branchesOf(node, types, path)
  const [first, second] = parts
  if (first === undefined) throw new Error(`${path} matches none of its types`)
  if (second === undefined) return convert({ ...first, ...annotations }, path)
  return { ...annotations, oneOf: parts.map((part) => convert(part, path)) }
}

function typeNames(value: unknown, path: string): readonly TypeName[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${path}.type is an empty list of types`)
  }
  const names: TypeName[] = []
  for (const entry of value) {
    const name = TYPE_NAMES.find((known) => known === entry)
    if (name === undefined) {
      throw new Error(
        `${path}.type has a name the conversion does not know: ${JSON.stringify(entry)}`,
      )
    }
    if (names.includes(name)) {
      throw new Error(`${path}.type names ${JSON.stringify(name)} more than once`)
    }
    names.push(name)
  }
  return names.includes("number") ? names.filter((name) => name !== "integer") : names
}

function annotationsOf(node: SchemaNode, path: string): SchemaNode {
  const annotations: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(node)) {
    if (!ANNOTATIONS.has(key)) continue
    if (TEXT.has(key) && typeof value !== "string") throw new Error(`${path}.${key} is not text`)
    annotations[key] = value
  }
  return annotations
}

function branchesOf(
  node: SchemaNode,
  types: readonly TypeName[],
  path: string,
): readonly SchemaNode[] {
  const branches = new Map<TypeName, Record<string, unknown>>()
  for (const type of types) branches.set(type, { type })
  for (const [key, value] of Object.entries(node)) {
    if (key === "$schema" || key === "type" || key.startsWith("x-")) continue
    if (ANNOTATIONS.has(key) || key === "enum" || key === "const") continue
    const owners = TYPE_NAMES.filter((type) => KEYWORDS_OF_TYPE[type].includes(key))
    if (owners.length === 0) {
      throw new Error(`${path}.${key} is a keyword the conversion does not know`)
    }
    const matching = types.filter((type) => owners.includes(type))
    if (matching.length === 0) {
      throw new Error(`${path}.${key} needs a type among ${owners.join(", ")}`)
    }
    for (const type of matching) {
      const branch = branches.get(type)
      if (branch !== undefined) branch[key] = value
    }
  }
  return keepMatchingValues(branches, node, path)
}

function keepMatchingValues(
  branches: ReadonlyMap<TypeName, Record<string, unknown>>,
  node: SchemaNode,
  path: string,
): readonly SchemaNode[] {
  const values = Object.hasOwn(node, "enum") ? enumList(node.enum, path) : undefined
  const hasConst = Object.hasOwn(node, "const")
  const kept: SchemaNode[] = []
  for (const [type, branch] of branches) {
    if (values !== undefined) {
      const matching = isScalar(type) ? values.filter((value) => matchesType(value, type)) : []
      if (matching.length === 0) continue
      branch.enum = matching
    }
    if (hasConst && !matchesType(node.const, type)) continue
    if (hasConst) branch.const = node.const
    kept.push(branch)
  }
  return kept
}

function enumList(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${path}.enum is not a list of values`)
  }
  return value
}

function matchesType(value: unknown, type: TypeName): boolean {
  switch (type) {
    case "string":
      return typeof value === "string"
    case "number":
      return typeof value === "number" && Number.isFinite(value)
    case "integer":
      return typeof value === "number" && Number.isInteger(value)
    case "boolean":
      return typeof value === "boolean"
    case "null":
      return value === null
    case "object":
    case "array":
      return false
  }
}

function exclusiveBranches(value: unknown, path: string): readonly SchemaNode[] {
  if (!Array.isArray(value) || value.length < 2) {
    throw new Error(`${path}.anyOf is not a list of at least two schemas`)
  }
  const branches = value.map((branch, index) => convert(branch, `${path}.anyOf[${index}]`))
  const types = branches.map((branch) => branch.type)
  if (types.some((type) => typeof type !== "string") || new Set(types).size !== types.length) {
    throw new Error(`${path}.anyOf has branches that may overlap`)
  }
  return branches
}

function valueType(value: unknown, path: string): string {
  if (!isNode(value) || typeof value.type !== "string" || Object.keys(value).length !== 1) {
    throw new Error(`${path}.additionalProperties is more than a type`)
  }
  return value.type
}

export function toolSchema(inputSchema: SchemaNode, tool: string): McpToolSchema {
  const converted = convert(inputSchema, tool)
  if (converted.type !== "object") throw new Error(`${tool}'s arguments are not an object`)
  assertSupportedJsonSchema(converted)
  return converted as McpToolSchema
}
