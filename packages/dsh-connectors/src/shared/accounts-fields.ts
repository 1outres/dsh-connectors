import {
  CREDENTIAL_FIELD_KEY,
  type CredentialField,
  MAX_CREDENTIAL_SERVER_LENGTH,
} from "../contract/connections"

export const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/

export const PRINTABLE_ASCII = /^[\x20-\x7e]*$/

export const CONTROL_CHARACTER = /\p{Cc}/u

export const SECRET_FIELD_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/

export { CREDENTIAL_FIELD_KEY }

export type ServerCheck =
  { readonly ok: true; readonly server: string } | { readonly ok: false; readonly problem: string }

export function checkServer(input: unknown): ServerCheck {
  if (typeof input !== "string") return { ok: false, problem: "the server URL must be text" }
  if (!URL.canParse(input.trim())) return { ok: false, problem: "the server URL is not a URL" }
  const url = new URL(input.trim())
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, problem: "the server URL must be an https or http URL" }
  }
  if (url.username !== "" || url.password !== "") {
    return { ok: false, problem: "the server URL must not hold a user name or a password" }
  }
  if (url.search !== "" || url.hash !== "" || input.includes("?") || input.includes("#")) {
    return { ok: false, problem: "the server URL must not hold a query or a fragment" }
  }
  const server = `${url.origin}${url.pathname.replace(/\/+$/, "")}`
  if (server.length > MAX_CREDENTIAL_SERVER_LENGTH) {
    return {
      ok: false,
      problem: `the server URL is longer than ${MAX_CREDENTIAL_SERVER_LENGTH} characters`,
    }
  }
  return { ok: true, server }
}

export function normalizeServer(input: unknown): string {
  const checked = checkServer(input)
  if (!checked.ok) throw new Error(checked.problem)
  return checked.server
}

export function isNormalServer(server: string): boolean {
  const checked = checkServer(server)
  return checked.ok && checked.server === server
}

export function consentProblem(server: string, plainHttp: unknown): string | undefined {
  if (plainHttp !== undefined && plainHttp !== true) return "plainHttp must be true"
  const plain = new URL(server).protocol === "http:"
  if (plain && plainHttp !== true) {
    return "an http URL sends the key without encryption; agree to it before you connect"
  }
  if (!plain && plainHttp === true) return "plainHttp is only for an http URL"
  return undefined
}

export function credentialFieldRequired(field: CredentialField): boolean {
  switch (field.kind) {
    case "secret":
      return true
    case "text":
      return field.required
  }
}

export function credentialPatternMatches(field: CredentialField, value: string): boolean {
  return field.pattern === undefined || new RegExp(field.pattern, "u").test(value)
}

export function credentialServerHost(server: string): string {
  return new URL(server).host
}

export function credentialServerPlain(server: string): boolean {
  return new URL(server).protocol === "http:"
}
