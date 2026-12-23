import type { SecretBytes } from "../contract"
import type { McpSecretValues } from "./auth"
import type { McpCallResult, McpContent } from "./protocol"

export type SecretRedactor = (text: string) => Promise<string>

const REDACTED = "[redacted]"

const decoder = new TextDecoder()

export function redactionsOf(
  names: readonly string[],
  values: McpSecretValues,
): readonly SecretBytes[] {
  const present = names.map((name) => {
    const value = values[name]
    if (value === undefined) throw new Error(`the account has no value for "${name}"`)
    return value
  })
  return present.map((value) => value.copy())
}

export function wipeRedactions(redactions: readonly SecretBytes[]): void {
  for (const secret of redactions) secret.wipe()
}

export function redactorOf(secrets: readonly SecretBytes[]): SecretRedactor {
  return async (text) => {
    let out = text
    for (const secret of secrets) {
      if (secret.spent) continue
      out = await secret.copy().use((bytes) => {
        const value = decoder.decode(bytes)
        return value === "" ? out : out.replaceAll(value, REDACTED)
      })
    }
    return out
  }
}

export async function redactFailure(error: unknown, redact: SecretRedactor): Promise<unknown> {
  if (!(error instanceof Error)) return error
  error.message = await redact(error.message)
  if (error.stack !== undefined) error.stack = await redact(error.stack)
  return error
}

async function redactValue(value: unknown, redact: SecretRedactor): Promise<unknown> {
  if (typeof value === "string") return redact(value)
  if (Array.isArray(value)) return Promise.all(value.map((entry) => redactValue(entry, redact)))
  if (value !== null && typeof value === "object") {
    const entries = await Promise.all(
      Object.entries(value).map(
        async ([key, entry]) => [key, await redactValue(entry, redact)] as const,
      ),
    )
    return Object.fromEntries(entries)
  }
  return value
}

async function redactContent(content: McpContent, redact: SecretRedactor): Promise<McpContent> {
  switch (content.type) {
    case "text":
      return { ...content, text: await redact(content.text) }
    case "resource_link":
      return {
        ...content,
        uri: await redact(content.uri),
        name: await redact(content.name),
        ...(content.description === undefined
          ? {}
          : { description: await redact(content.description) }),
      }
    case "resource":
      return content.resource.kind === "text"
        ? {
            ...content,
            resource: { ...content.resource, text: await redact(content.resource.text) },
          }
        : content
    default:
      return content
  }
}

export async function redactMcpResult(
  result: McpCallResult,
  redact: SecretRedactor,
): Promise<McpCallResult> {
  return {
    ...result,
    content: await Promise.all(result.content.map((block) => redactContent(block, redact))),
    ...(result.structuredContent === undefined
      ? {}
      : { structuredContent: await redactValue(result.structuredContent, redact) }),
  }
}
