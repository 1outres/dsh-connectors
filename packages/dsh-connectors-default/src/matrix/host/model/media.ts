import type { MatrixEvent } from "./event"
import { recordField, stringField } from "./fields"

function urisOfContent(content: Readonly<Record<string, unknown>>): readonly string[] {
  const info = recordField(content, "info")
  return [
    stringField(content, "url"),
    info === undefined ? undefined : stringField(info, "thumbnail_url"),
  ].filter((uri): uri is string => uri !== undefined)
}

export function mediaUrisOf(event: MatrixEvent): readonly string[] {
  const edited = recordField(event.content, "m.new_content")
  return [...urisOfContent(event.content), ...(edited === undefined ? [] : urisOfContent(edited))]
}
