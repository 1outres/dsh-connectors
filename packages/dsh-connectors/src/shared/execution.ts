import type { ConnectorJson } from "../contract"

export function boundedData(data: ConnectorJson, max: number): ConnectorJson {
  const text = JSON.stringify(data)
  return text.length <= max ? data : { truncated: true, json: text.slice(0, max) }
}

export function boundedText(text: string, max: number): string {
  return text.length <= max
    ? text
    : `${text.slice(0, max)}\n[… cut: ${text.length - max} more characters]`
}
