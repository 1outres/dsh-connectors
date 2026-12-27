const wrap = (text: string, before: string, after: string) =>
  text === "" ? text : `${before}${text}${after}`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const plainOf = (item: unknown): string => {
  if (!isRecord(item)) return ""
  if (typeof item.plain_text === "string") return item.plain_text
  if (isRecord(item.text) && typeof item.text.content === "string") return item.text.content
  return ""
}

export function richTextPlain(items: readonly unknown[]): string {
  return items.map(plainOf).join("")
}

export function richTextMarkdown(items: readonly unknown[]): string {
  return items
    .map((item) => {
      if (!isRecord(item)) return ""
      if (item.type === "equation") {
        const equation = isRecord(item.equation) ? item.equation.expression : undefined
        return `$${typeof equation === "string" ? equation : plainOf(item)}$`
      }
      const annotations = isRecord(item.annotations) ? item.annotations : undefined
      let text = plainOf(item)
      if (typeof item.href === "string" && item.href !== "") {
        text = `[${text}](${item.href})`
      }
      if (annotations?.code === true) text = wrap(text, "`", "`")
      if (annotations?.bold === true) text = wrap(text, "**", "**")
      if (annotations?.italic === true) text = wrap(text, "*", "*")
      if (annotations?.strikethrough === true) text = wrap(text, "~~", "~~")
      return text
    })
    .join("")
}

export function richTextOf(text: string, chunk = 2_000): readonly record[] {
  const parts: record[] = []
  for (let at = 0; at < text.length; at += chunk) {
    parts.push({
      type: "text",
      text: { content: text.slice(at, at + chunk) },
    })
  }
  return parts.length === 0 ? [{ type: "text", text: { content: "" } }] : parts
}

type record = { readonly type: "text"; readonly text: { readonly content: string } }
