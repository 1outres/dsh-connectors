import type { CredentialField, OAuthClientAuthMethod } from "../contract/connections"
import { MAX_OAUTH_CLIENT_SECRET, OAUTH_CLIENT_AUTH_METHODS } from "../contract/connections"
import {
  CONTROL_CHARACTER,
  credentialFieldRequired,
  credentialPatternMatches,
  PRINTABLE_ASCII,
} from "./accounts-fields"

const CONNECTION_ID = /^[a-z][a-z0-9-]*$/
const OAUTH_CLIENT_ID = /^[\x21-\x7e]{1,512}$/
const CLIENT_SECRET = /^\S{1,512}$/

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export function connectionIdProblem(value: unknown): string | undefined {
  if (typeof value !== "string" || !CONNECTION_ID.test(value)) {
    return "the connection id must be lower-case letters, digits and -, starting with a letter"
  }
  return undefined
}

export function oauthClientIdProblem(value: unknown): string | undefined {
  if (typeof value !== "string") return "clientId must be text"
  if (value === "" || !OAUTH_CLIENT_ID.test(value)) {
    return "clientId must be printable characters without spaces"
  }
  return undefined
}

export function oauthClientSecretProblem(value: unknown): string | undefined {
  if (typeof value !== "string") return "the secret must be text"
  if (value === "" || value.length > MAX_OAUTH_CLIENT_SECRET || !CLIENT_SECRET.test(value)) {
    return `the secret must be 1 to ${MAX_OAUTH_CLIENT_SECRET} characters without spaces`
  }
  return undefined
}

export function oauthClientAuthMethodProblem(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    !(OAUTH_CLIENT_AUTH_METHODS as readonly string[]).includes(value)
  ) {
    return "authMethod must be none, client_secret_post or client_secret_basic"
  }
  return undefined
}

export function oauthClientAuthMethodOf(value: unknown): OAuthClientAuthMethod | undefined {
  return typeof value === "string" &&
    (OAUTH_CLIENT_AUTH_METHODS as readonly string[]).includes(value)
    ? (value as OAuthClientAuthMethod)
    : undefined
}

const GRANT_KEYS = new Set(["version", "refreshToken", "scopes", "subject", "email"])

export function connectionGrantProblem(value: unknown): string | undefined {
  if (!isObject(value)) return "the grant must be an object"
  for (const key of Object.keys(value)) {
    if (!GRANT_KEYS.has(key)) return `"${key}" is not part of a grant`
  }
  if (value.version !== 1) return "the grant version must be 1"
  if (typeof value.refreshToken !== "string" || value.refreshToken === "") {
    return "the grant needs a refresh token"
  }
  if (!Array.isArray(value.scopes) || value.scopes.some((scope) => typeof scope !== "string")) {
    return "the grant scopes must be a list of text"
  }
  if (typeof value.subject !== "string") return "the grant subject must be text"
  if (value.email !== undefined && typeof value.email !== "string") {
    return "the grant email must be text"
  }
  return undefined
}

function fieldValueProblem(field: CredentialField, value: string, secretAscii: boolean) {
  if (value === "") {
    return credentialFieldRequired(field) ? `the field "${field.label.en}" is required` : undefined
  }
  if (value.length > field.maxLength) {
    return `the field "${field.label.en}" is longer than ${field.maxLength} characters`
  }
  if (CONTROL_CHARACTER.test(value)) {
    return `the field "${field.label.en}" has control characters`
  }
  if (!credentialPatternMatches(field, value)) {
    return `the field "${field.label.en}" does not match its pattern`
  }
  if (secretAscii && field.kind === "secret" && !PRINTABLE_ASCII.test(value)) {
    return `the field "${field.label.en}" must be plain ASCII text`
  }
  return undefined
}

interface FieldSet {
  readonly name: string
  readonly fields: readonly CredentialField[]
}

function valuesProblem(
  provider: FieldSet,
  parameters: unknown,
  secrets: unknown,
  secretAscii: boolean,
): string | undefined {
  if (!isObject(parameters)) return "the parameters must be an object"
  if (!isObject(secrets)) return "the secret values must be an object"
  const declared = new Map(provider.fields.map((field) => [field.key, field]))
  for (const [key, value] of Object.entries(parameters)) {
    const field = declared.get(key)
    if (field === undefined) return `"${key}" is not a field of ${provider.name}`
    if (field.kind !== "text") return `"${key}" is not a text field of ${provider.name}`
    if (typeof value !== "string") return `the field "${field.label.en}" must be text`
  }
  for (const [key, value] of Object.entries(secrets)) {
    const field = declared.get(key)
    if (field === undefined) return `"${key}" is not a field of ${provider.name}`
    if (field.kind !== "secret") return `"${key}" is not a secret field of ${provider.name}`
    if (typeof value !== "string") return `the field "${field.label.en}" must be text`
  }
  for (const field of provider.fields) {
    const given = field.kind === "text" ? parameters[field.key] : secrets[field.key]
    if (typeof given !== "string") {
      if (credentialFieldRequired(field)) return `the field "${field.label.en}" is required`
      continue
    }
    const problem = fieldValueProblem(field, given, secretAscii)
    if (problem !== undefined) return problem
  }
  return undefined
}

export function credentialValuesProblem(
  provider: FieldSet,
  parameters: unknown,
  secrets: unknown,
): string | undefined {
  return valuesProblem(provider, parameters, secrets, true)
}

export function secretValuesProblem(provider: FieldSet, secrets: unknown): string | undefined {
  return valuesProblem(provider, {}, secrets, false)
}
