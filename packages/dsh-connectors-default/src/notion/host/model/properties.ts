import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { oneLine } from "../../../mail/library"
import type { RichText } from "../notion/answers"
import { richTextMarkdown, richTextPlain } from "./rich-text"
import { truncate } from "./text"

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const richText = (value: unknown): string => {
  if (Array.isArray(value)) return richTextMarkdown(value as RichText[])
  if (isRecord(value) && Array.isArray(value.title)) {
    return richTextMarkdown(value.title as RichText[])
  }
  return value === undefined || value === null ? "" : String(value)
}

const names = (value: unknown): string => {
  if (!Array.isArray(value)) return ""
  return value
    .map((item) => {
      if (!isRecord(item)) return ""
      if (typeof item.name === "string") return item.name
      if (typeof item.id === "string") return item.id
      return ""
    })
    .filter((item) => item !== "")
    .join(", ")
}

const dateText = (value: unknown): string => {
  if (!isRecord(value)) return ""
  const start = typeof value.start === "string" ? value.start : ""
  const end = typeof value.end === "string" ? value.end : ""
  const zone = typeof value.time_zone === "string" ? ` (${value.time_zone})` : ""
  if (start === "") return ""
  return end === "" || end === start ? `${start}${zone}` : `${start} - ${end}${zone}`
}

const userText = (value: unknown): string => {
  if (!isRecord(value)) return ""
  if (typeof value.name === "string" && value.name !== "") return value.name
  return typeof value.id === "string" ? value.id : ""
}

const PROPERTY_TYPES = [
  "title",
  "rich_text",
  "number",
  "checkbox",
  "select",
  "status",
  "multi_select",
  "date",
  "people",
  "files",
  "relation",
  "formula",
  "rollup",
  "url",
  "email",
  "phone_number",
  "created_time",
  "last_edited_time",
  "created_by",
  "last_edited_by",
  "unique_id",
  "verification",
] as const

const typeOf = (value: Record<string, unknown>): string => {
  if (typeof value.type === "string") return value.type
  return PROPERTY_TYPES.find((type) => Object.hasOwn(value, type)) ?? ""
}

export function renderPropertyValue(value: unknown): string {
  if (!isRecord(value)) return value === undefined || value === null ? "" : String(value)
  const type = typeOf(value)
  switch (type) {
    case "title":
    case "rich_text":
      return richText(value[type])
    case "number":
      return typeof value.number === "number" ? String(value.number) : ""
    case "checkbox":
      return value.checkbox === true ? "checked" : "unchecked"
    case "select":
    case "status":
      return isRecord(value[type]) && typeof value[type].name === "string" ? value[type].name : ""
    case "multi_select":
      return names(value.multi_select)
    case "date":
      return dateText(value.date)
    case "people":
      return names(value.people)
    case "files":
      return names(value.files)
    case "relation":
      return names(value.relation)
    case "url":
    case "email":
    case "phone_number":
      return typeof value[type] === "string" ? value[type] : ""
    case "created_time":
    case "last_edited_time":
      return typeof value[type] === "string" ? value[type] : ""
    case "created_by":
    case "last_edited_by":
      return userText(value[type])
    case "formula": {
      const formula = value.formula
      if (!isRecord(formula)) return ""
      const kind = typeof formula.type === "string" ? formula.type : ""
      if (kind === "number") return formula.number === null ? "" : String(formula.number)
      if (kind === "boolean") return formula.boolean === true ? "true" : "false"
      if (kind === "date") return dateText(formula.date)
      if (kind === "string") return typeof formula.string === "string" ? formula.string : ""
      return JSON.stringify(formula)
    }
    case "rollup": {
      const rollup = value.rollup
      if (!isRecord(rollup)) return ""
      const kind = typeof rollup.type === "string" ? rollup.type : ""
      if (kind === "number") return rollup.number === null ? "" : String(rollup.number)
      if (kind === "date") return dateText(rollup.date)
      if (kind === "array") {
        return Array.isArray(rollup.array)
          ? rollup.array.map((item) => renderPropertyValue(item)).join(", ")
          : ""
      }
      return JSON.stringify(rollup)
    }
    case "unique_id": {
      const unique = value.unique_id
      if (!isRecord(unique)) return ""
      return `${typeof unique.prefix === "string" ? unique.prefix : ""}${unique.number ?? ""}`
    }
    case "verification": {
      const verification = value.verification
      if (!isRecord(verification)) return ""
      return `${verification.state ?? ""}${verification.verified_by ? ` by ${verification.verified_by}` : ""}${verification.date ? ` on ${verification.date}` : ""}`
    }
    default:
      return ""
  }
}

export function propertyEntries(properties: Record<string, unknown>) {
  return Object.entries(properties).map(([name, value]) => ({
    name,
    value,
    text: renderPropertyValue(value),
  }))
}

export function titleOfProperties(properties: Record<string, unknown>): string {
  for (const [name, value] of Object.entries(properties)) {
    if (isRecord(value) && value.type === "title") {
      const text = richText(value.title)
      return text === "" ? name : text
    }
  }
  return ""
}

export function propertySummaryData(properties: Record<string, unknown>, max = 300): ConnectorJson {
  return Object.fromEntries(
    propertyEntries(properties).map(({ name, text }) => [name, truncate(oneLine(text), max)]),
  )
}

export function propertyItemText(item: unknown): string {
  if (!isRecord(item)) return ""
  if (item.object === "list" && Array.isArray(item.results)) {
    return item.results.map((entry) => propertyItemText(entry)).join("\n")
  }
  const type = typeof item.type === "string" ? item.type : ""
  if (type === "") return ""
  if (type === "title" || type === "rich_text") {
    const value = item[type]
    return Array.isArray(value) ? richText(value) : richText(value)
  }
  return renderPropertyValue({ type, [type]: item[type] })
}

export const plainTitle = (properties: Record<string, unknown>) =>
  oneLine(titleOfProperties(properties))

export const titleRichText = (text: string) => [
  {
    type: "title" as const,
    title: [{ type: "text" as const, text: { content: text } }],
  },
]

export const plainRichText = (items: readonly RichText[]) => richTextPlain(items)

const optionNames = (value: unknown): string[] => {
  if (!isRecord(value) || !Array.isArray(value.options)) return []
  return value.options
    .map((option) => (isRecord(option) && typeof option.name === "string" ? option.name : ""))
    .filter((name) => name !== "")
}

export function propertySchemaData(property: unknown): ConnectorJson {
  if (!isRecord(property)) return {}
  const type = typeof property.type === "string" ? property.type : "unknown"
  const options = optionNames(property[type])
  const relation =
    isRecord(property.relation) && typeof property.relation.data_source_id === "string"
      ? property.relation.data_source_id
      : null
  return {
    id: typeof property.id === "string" ? property.id : "",
    type,
    ...(options.length === 0 ? {} : { options }),
    ...(relation === null ? {} : { relationDataSourceId: relation }),
  }
}

export function propertySchemaLine(name: string, property: unknown): string {
  if (!isRecord(property)) return `- ${oneLine(name)}`
  const type = typeof property.type === "string" ? property.type : "unknown"
  const id = typeof property.id === "string" ? property.id : ""
  const options = optionNames(property[type])
  const relation =
    isRecord(property.relation) && typeof property.relation.data_source_id === "string"
      ? ` → data source ${property.relation.data_source_id}`
      : ""
  return `- ${oneLine(name)} (id ${id || "unknown"}, ${type}${options.length === 0 ? "" : `: ${options.join(", ")}`}${relation})`
}
