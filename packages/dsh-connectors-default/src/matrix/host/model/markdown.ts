const CONTROL = /[\p{Cc}\p{Cf}]/u

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function safeHref(raw: string): string | undefined {
  const value = raw.trim()
  if (value === "" || CONTROL.test(value)) return undefined
  try {
    const url = new URL(value)
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") {
      return value
    }
  } catch {
    return undefined
  }
  return undefined
}

function inline(text: string): string {
  let out = ""
  let at = 0
  while (at < text.length) {
    const char = text[at] ?? ""
    if (char === "`") {
      const end = text.indexOf("`", at + 1)
      if (end > at + 1) {
        out += `<code>${escapeHtml(text.slice(at + 1, end))}</code>`
        at = end + 1
        continue
      }
      out += "`"
      at += 1
      continue
    }
    if (text.startsWith("**", at)) {
      const end = text.indexOf("**", at + 2)
      if (end > at + 2) {
        out += `<strong>${inline(text.slice(at + 2, end))}</strong>`
        at = end + 2
        continue
      }
      out += "*"
      at += 1
      continue
    }
    if (char === "*") {
      const end = text.indexOf("*", at + 1)
      if (end > at + 1) {
        out += `<em>${inline(text.slice(at + 1, end))}</em>`
        at = end + 1
        continue
      }
      out += "*"
      at += 1
      continue
    }
    if (char === "[") {
      const link = /^\[([^\]]*)\]\(([^)\s]+)\)/.exec(text.slice(at))
      if (link !== null) {
        const href = safeHref(link[2] ?? "")
        if (href !== undefined) {
          out += `<a href="${escapeHtml(href)}">${inline(link[1] ?? "")}</a>`
          at += link[0].length
          continue
        }
      }
      out += "["
      at += 1
      continue
    }
    out += escapeHtml(char)
    at += 1
  }
  return out
}

interface ListItem {
  readonly ordered: boolean
  readonly text: string
}

function listItemOf(line: string): ListItem | undefined {
  const unordered = /^\s{0,3}[-*+]\s+(.*)$/.exec(line)
  if (unordered !== null) return { ordered: false, text: unordered[1] ?? "" }
  const ordered = /^\s{0,3}\d+[.)]\s+(.*)$/.exec(line)
  if (ordered !== null) return { ordered: true, text: ordered[1] ?? "" }
  return undefined
}

function quoteOf(line: string): string | undefined {
  const match = /^\s{0,3}>\s?(.*)$/.exec(line)
  return match === null ? undefined : (match[1] ?? "")
}

export function markdownToHtml(text: string): string {
  const lines = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n")
  const blocks: string[] = []
  let at = 0
  while (at < lines.length) {
    const line = lines[at] ?? ""
    if (line.trim() === "") {
      at += 1
      continue
    }
    if (line.trimStart().startsWith("```")) {
      at += 1
      const code: string[] = []
      while (at < lines.length && !(lines[at] ?? "").trimStart().startsWith("```")) {
        code.push(lines[at] ?? "")
        at += 1
      }
      if (at < lines.length) at += 1
      blocks.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`)
      continue
    }
    const item = listItemOf(line)
    if (item !== undefined) {
      const ordered = item.ordered
      const items: string[] = []
      while (at < lines.length) {
        const next = listItemOf(lines[at] ?? "")
        if (next === undefined || next.ordered !== ordered) break
        items.push(`<li>${inline(next.text)}</li>`)
        at += 1
      }
      const tag = ordered ? "ol" : "ul"
      blocks.push(`<${tag}>\n${items.join("\n")}\n</${tag}>`)
      continue
    }
    if (quoteOf(line) !== undefined) {
      const quoted: string[] = []
      while (at < lines.length) {
        const next = quoteOf(lines[at] ?? "")
        if (next === undefined) break
        quoted.push(next)
        at += 1
      }
      blocks.push(`<blockquote><p>${quoted.map(inline).join("<br />")}</p></blockquote>`)
      continue
    }
    const paragraph: string[] = []
    while (at < lines.length) {
      const next = lines[at] ?? ""
      if (
        next.trim() === "" ||
        next.trimStart().startsWith("```") ||
        listItemOf(next) !== undefined ||
        quoteOf(next) !== undefined
      ) {
        break
      }
      paragraph.push(inline(next))
      at += 1
    }
    blocks.push(`<p>${paragraph.join("<br />")}</p>`)
  }
  return blocks.join("\n")
}
