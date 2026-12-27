export function titleLc(title: string): string {
  return title.toLowerCase().replace(/ /g, "_")
}

export function sameTitle(left: string, right: string): boolean {
  return titleLc(left) === titleLc(right)
}

export function encodeTitle(title: string): string {
  return title
    .replace(/%/g, "%25")
    .replace(/\//g, "%2F")
    .replace(/\?/g, "%3F")
    .replace(/#/g, "%23")
    .replace(/ /g, "_")
}

export function pageUrl(server: string, project: string, title: string): string {
  const base = server.replace(/\/+$/, "")
  return `${base}/${encodeURIComponent(project)}/${encodeTitle(title)}`
}

export function titleOf(value: string, name = "title"): string {
  const title = value.trim()
  if (title === "") throw new Error(`${name} must not be blank`)
  if (/[\r\n]/.test(title)) throw new Error(`${name} must be a single line`)
  return title
}

export function projectsOf(value: unknown): readonly string[] {
  if (typeof value !== "string") return []
  return value
    .split(/[\s,]+/)
    .map((project) => project.trim())
    .filter((project) => project !== "")
}
