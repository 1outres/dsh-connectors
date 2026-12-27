import type { ConnectorPreviewField } from "@loutres/dsh-connectors/contract"
import { bounded, oneLine, untrusted } from "../../../mail/library"

export const LIST_RESULT_CHARS = 64_000
export const DOCUMENT_RESULT_CHARS = 100_000
export const DIFF_RESULT_CHARS = 100_000
export const LOG_RESULT_CHARS = 64_000

export interface PageArguments {
  readonly limit?: number
  readonly page?: number
}

export function pageOf(
  args: PageArguments,
  byDefault = 20,
  maximum = 100,
): { readonly limit: number; readonly page: number } {
  return {
    limit: bounded(args.limit, 1, maximum, byDefault, "limit"),
    page: bounded(args.page, 1, Number.MAX_SAFE_INTEGER, 1, "page"),
  }
}

export function positive(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`)
  }
  return value
}

export function text(value: string, name: string): string {
  if (value.trim() === "") throw new Error(`${name} must not be blank`)
  return value
}

export function repoOf(repository: string): { readonly owner: string; readonly repo: string } {
  const match = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(repository)
  if (match === null) throw new Error("repository must be owner/name")
  return { owner: match[1] ?? "", repo: match[2] ?? "" }
}

export function checkedPath(value: string | undefined, allowRoot: boolean): string {
  if (value === undefined || value === "") {
    if (allowRoot) return ""
    throw new Error("path is needed")
  }
  if (value.startsWith("/") || value.endsWith("/")) {
    throw new Error("path must not start or end with a slash")
  }
  const segments = value.split("/")
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error("path must not have empty, . or .. segments")
  }
  return value
}

export function branchName(value: string): string {
  if (value.trim() === "" || value.startsWith("-") || value.includes("..") || value.includes(" ")) {
    throw new Error("branch name is not valid")
  }
  if (value.startsWith("/") || value.endsWith("/") || value.endsWith(".lock")) {
    throw new Error("branch name is not valid")
  }
  return value
}

export function commitish(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  if (value.trim() === "" || value.includes(" ") || value.includes("..")) {
    throw new Error("ref name is not valid")
  }
  return value
}

export function refName(value: string): string {
  if (value.trim() === "" || value.includes(" ") || value.includes("..")) {
    throw new Error("ref name is not valid")
  }
  return value
}

export function userLogin(user: { readonly login: string } | null | undefined): string {
  return user === null || user === undefined ? "unknown" : oneLine(user.login)
}

export interface FittedBody {
  readonly text: string
  readonly shown: number
}

const NOTE_ROOM = 160

export function fittedBody(
  label: string,
  body: string,
  offset: number,
  room: number,
  again: (next: number) => string,
): FittedBody {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > body.length) {
    throw new Error(`offset must be from 0 to ${body.length}, the length of the text`)
  }
  const space = room - untrusted(label, "").length - NOTE_ROOM
  if (space < 1) throw new Error("the result has no room for the text")
  const part = body.slice(offset, offset + space)
  const next = offset + part.length
  const framed = untrusted(label, part)
  return {
    text:
      next < body.length
        ? `${framed}\n[${body.length - next} more characters: ${again(next)}]`
        : framed,
    shown: part.length,
  }
}

export function paginationData(
  page: { readonly limit: number; readonly page: number },
  hasNext: boolean,
): { readonly page: number; readonly perPage: number; readonly hasNext: boolean } {
  return { page: page.page, perPage: page.limit, hasNext }
}

export function moreText(page: { readonly page: number }, hasNext: boolean): string {
  return hasNext ? `More: call again with page ${page.page + 1}.` : ""
}

export interface Change {
  readonly label: string
  readonly now: string
  readonly next: string
}

export function changeFields(changes: readonly Change[]): ConnectorPreviewField[] {
  return changes.map((change) => ({
    label: change.label,
    value: `${change.now} → ${change.next}`,
  }))
}

export function changedNote(changes: readonly Change[]): string {
  return changes.length === 0
    ? ""
    : `changed ${changes.map((change) => `${change.label} ${change.next}`).join(", ")}`
}

export function bodyPreview(body: string, maximum = 500): string {
  const line = oneLine(body)
  return line.length <= maximum ? line : `${line.slice(0, maximum)}…`
}

export function lineOf(parts: readonly (string | false | undefined)[]): string {
  return parts.filter((part): part is string => typeof part === "string" && part !== "").join(" · ")
}
