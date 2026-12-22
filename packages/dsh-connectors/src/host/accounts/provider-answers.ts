import type { ConnectionAccount } from "../../contract/connections"
import type { ConnectorText } from "../../contract/json"

const MAX_TEXT = 2000

export function textOf(value: unknown, what: string): ConnectorText {
  if (typeof value !== "object" || value === null) throw new Error(`${what} is not text`)
  const { en, ja } = value as { en?: unknown; ja?: unknown }
  if (typeof en !== "string" || en.length > MAX_TEXT) throw new Error(`${what} is not text`)
  if (ja === undefined) return { en }
  if (typeof ja !== "string" || ja.length > MAX_TEXT) throw new Error(`${what} is not text`)
  return { en, ja }
}

export function accountOf(input: unknown): ConnectionAccount {
  if (typeof input !== "object" || input === null) throw new Error("the provider gave no account")
  const { subject, email, name } = input as Record<string, unknown>
  if (typeof subject !== "string" || subject === "") {
    throw new Error("the provider gave an account without a subject")
  }
  if (email !== undefined && typeof email !== "string") {
    throw new Error("the provider gave an email that is not text")
  }
  if (name !== undefined && typeof name !== "string") {
    throw new Error("the provider gave a name that is not text")
  }
  return {
    subject,
    ...(email === undefined ? {} : { email }),
    ...(name === undefined ? {} : { name }),
  }
}
