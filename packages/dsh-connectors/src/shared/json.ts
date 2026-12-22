import type { ConnectorJson } from "../contract"

export function isConnectorJson(value: unknown, depth = 0): value is ConnectorJson {
  if (depth > 64) return false
  if (value === null || typeof value === "string" || typeof value === "boolean") return true
  if (typeof value === "number") return Number.isFinite(value)
  if (Array.isArray(value)) return value.every((item) => isConnectorJson(item, depth + 1))
  if (typeof value !== "object") return false
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return false
  return Object.values(value).every((item) => isConnectorJson(item, depth + 1))
}

export function canonicalJson(value: ConnectorJson): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`
  const record = value as { readonly [key: string]: ConnectorJson }
  const keys = Object.keys(record).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key] as ConnectorJson)}`).join(",")}}`
}

export function isConnectorJsonObject(
  value: unknown,
): value is { readonly [key: string]: ConnectorJson } {
  return (
    isConnectorJson(value) && typeof value === "object" && value !== null && !Array.isArray(value)
  )
}
