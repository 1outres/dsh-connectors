import type { ConnectorPreview } from "../contract"

export function previewProblem(preview: unknown): string | undefined {
  if (typeof preview !== "object" || preview === null) return "the preview is not an object"
  const { title, fields, body } = preview as Partial<Record<keyof ConnectorPreview, unknown>>
  if (typeof title !== "string" || title.trim() === "") return "the preview has no title"
  if (body !== undefined && typeof body !== "string") return "the preview body is not text"
  if (
    !Array.isArray(fields) ||
    !fields.every(
      (field: unknown) =>
        typeof field === "object" &&
        field !== null &&
        typeof (field as { readonly label?: unknown }).label === "string" &&
        typeof (field as { readonly value?: unknown }).value === "string",
    )
  ) {
    return "the preview fields are not label/value texts"
  }
  return undefined
}
