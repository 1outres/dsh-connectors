import type { ConnectorAccountRule } from "../contract"

import {
  type ConnectionInfo,
  MAX_CONNECTION_LABEL,
  MAX_OAUTH_CLIENT_SECRET,
  OAUTH_CLIENT_AUTH_METHODS,
  type OAuthClientAuthMethod,
  type OAuthClientChange,
  type OAuthClientRegistration,
} from "../contract/connections"

const OAUTH_CLIENT_ID = /^[\x21-\x7e]{1,512}$/

const CLIENT_SECRET = /^\S{1,512}$/

export function connectionLabelProblem(label: string): string | undefined {
  const trimmed = label.trim()
  if (trimmed === "") return "the label is empty"
  if (trimmed.length > MAX_CONNECTION_LABEL)
    return `the label is longer than ${MAX_CONNECTION_LABEL} characters`
  if (/[\p{Cc}\p{Cf}]/u.test(trimmed)) return "the label has control characters"
  return undefined
}

export function connectionName(connection: Pick<ConnectionInfo, "label" | "account">): string {
  const { email } = connection.account
  return email === undefined || email.toLowerCase() === connection.label.toLowerCase()
    ? connection.label
    : `${connection.label} <${email}>`
}

export function signInOriginOf(input: unknown): string {
  if (typeof input !== "string") throw new Error("origin must be the Web UI's origin")
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new Error("origin is not a URL")
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.origin !== input) {
    throw new Error("origin must be an http(s) origin without a path")
  }
  return url.origin
}

export function isOAuthClientAuthMethod(value: string): value is OAuthClientAuthMethod {
  return (OAUTH_CLIENT_AUTH_METHODS as readonly string[]).includes(value)
}

export function oauthClientRegistrationOf(value: unknown, what: string): OAuthClientRegistration {
  if (typeof value !== "object" || value === null) {
    throw new Error(`${what} registered no OAuth client`)
  }
  const { clientId, clientSecret, tokenEndpointAuthMethod } = value as Record<string, unknown>
  if (typeof clientId !== "string" || !OAUTH_CLIENT_ID.test(clientId)) {
    throw new Error(`${what} registered a client id that is not printable characters`)
  }
  if (
    typeof tokenEndpointAuthMethod !== "string" ||
    !isOAuthClientAuthMethod(tokenEndpointAuthMethod)
  ) {
    throw new Error(
      `${what} registered a client that uses an authentication this platform does not know`,
    )
  }
  if (tokenEndpointAuthMethod === "none") {
    return { clientId, tokenEndpointAuthMethod }
  }
  if (
    typeof clientSecret !== "string" ||
    clientSecret === "" ||
    clientSecret.length > MAX_OAUTH_CLIENT_SECRET
  ) {
    throw new Error(`${what} registered a client without a usable secret`)
  }
  return { clientId, clientSecret, tokenEndpointAuthMethod }
}

export function parseOAuthClientChange(input: unknown): OAuthClientChange {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("the change must be an object")
  }
  const { clientId, clientSecret, ...rest } = input as Record<string, unknown>
  if (Object.keys(rest).length > 0) {
    throw new Error(`"${Object.keys(rest)[0]}" is not part of the change`)
  }
  if (typeof clientId !== "string") throw new Error("clientId must be text")
  const id = clientId.trim()
  if (id !== "" && !OAUTH_CLIENT_ID.test(id)) {
    throw new Error("clientId must be printable characters without spaces")
  }
  const secret = clientSecret as { readonly op?: unknown; readonly value?: unknown } | undefined
  switch (secret?.op) {
    case "keep":
    case "clear":
      return { clientId: id, clientSecret: { op: secret.op } }
    case "set": {
      if (typeof secret.value !== "string") throw new Error("the secret must be text")
      const value = secret.value.trim()
      if (value === "" || value.length > MAX_OAUTH_CLIENT_SECRET || !CLIENT_SECRET.test(value)) {
        throw new Error(
          `the secret must be 1 to ${MAX_OAUTH_CLIENT_SECRET} characters without spaces`,
        )
      }
      return { clientId: id, clientSecret: { op: "set", value } }
    }
    default:
      throw new Error("clientSecret must be keep, set or clear")
  }
}

export type AccountChoice =
  { readonly ok: true; readonly id: string } | { readonly ok: false; readonly reason: string }

export interface AccountSource {
  readonly ids: readonly string[]
  readonly usable: readonly string[]
  info(connectionId: string): ConnectionInfo | undefined
}

function namesOf(ids: readonly string[], info: (id: string) => ConnectionInfo | undefined): string {
  return ids
    .map((id) => {
      const connection = info(id)
      if (connection === undefined) return id
      return connection.label
    })
    .join(", ")
}

function matches(connection: ConnectionInfo, wanted: string): boolean {
  return (
    connection.account.email?.toLowerCase() === wanted || connection.label.toLowerCase() === wanted
  )
}

export function chooseAccount(
  _rule: ConnectorAccountRule,
  source: AccountSource,
  requested: string,
): AccountChoice {
  if (source.ids.length === 0) {
    return { ok: false, reason: "the connector needs an account, and no account is assigned" }
  }
  if (source.usable.length === 0) {
    return {
      ok: false,
      reason: "the connector needs an account, and no assigned account can be used now",
    }
  }
  const wanted = requested.trim().toLowerCase()
  const usable = source.usable.filter((id) => {
    const info = source.info(id)
    return info !== undefined && matches(info, wanted)
  })
  if (usable.length > 1) {
    return {
      ok: false,
      reason: `"${requested}" names more than one account: use the email of the account`,
    }
  }
  const [chosen] = usable
  if (chosen !== undefined) return { ok: true, id: chosen }
  const assigned = source.ids.find((id) => {
    const info = source.info(id)
    return info !== undefined && matches(info, wanted)
  })
  if (assigned !== undefined) {
    return { ok: false, reason: `the account "${requested}" cannot be used now` }
  }
  return {
    ok: false,
    reason: `no account "${requested}" of this connector; its accounts: ${namesOf(source.ids, source.info)}`,
  }
}
