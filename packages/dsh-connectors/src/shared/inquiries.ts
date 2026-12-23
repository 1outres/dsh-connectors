import type {
  ConnectorText,
  InquiryAnswerResult,
  InquiryChoice,
  InquiryContext,
  InquiryRequest,
} from "../contract"
import { INQUIRY_CHOICE_ID, MAX_INQUIRY_CHOICES } from "../contract"
import { isConnectorJson } from "./json"

export const INQUIRY_MIN_TTL_MS = 60_000
export const INQUIRY_MAX_TTL_MS = 30 * 24 * 60 * 60_000
export const INQUIRY_RETENTION_MS = 7 * 24 * 60 * 60_000

const TONES = ["neutral", "allow", "deny"] as const

export function inquiryTtlProblem(ttlMs: number): string | undefined {
  if (!Number.isSafeInteger(ttlMs)) return "ttlMs must be an integer"
  if (ttlMs < INQUIRY_MIN_TTL_MS || ttlMs > INQUIRY_MAX_TTL_MS) {
    return `ttlMs must be between ${INQUIRY_MIN_TTL_MS} and ${INQUIRY_MAX_TTL_MS} ms`
  }
  return undefined
}

function textProblem(
  value: unknown,
  what: string,
  missing = "has no English text",
): string | undefined {
  if (typeof value !== "object" || value === null) return `${what} ${missing}`
  const text = value as { readonly en?: unknown; readonly ja?: unknown }
  if (typeof text.en !== "string" || text.en.trim() === "") {
    return `${what} ${missing}`
  }
  if (text.ja !== undefined && typeof text.ja !== "string") {
    return `${what} ${missing}`
  }
  return undefined
}

function choiceProblem(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return "an inquiry choice is not an object"
  const choice = value as Partial<InquiryChoice>
  if (typeof choice.id !== "string" || choice.id === "") return "an inquiry choice has no id"
  if (!INQUIRY_CHOICE_ID.test(choice.id)) {
    return `the inquiry choice "${choice.id}" has an invalid id`
  }
  const label = textProblem(
    choice.label,
    `the inquiry choice "${choice.id}"`,
    "has no English label",
  )
  if (label !== undefined) return label
  if (!TONES.includes(choice.tone as never)) {
    return `the inquiry choice "${choice.id}" has an unknown tone`
  }
  return undefined
}

function choicesProblem(value: unknown): string | undefined {
  if (!Array.isArray(value) || value.length === 0) return "the inquiry has no choices"
  if (value.length > MAX_INQUIRY_CHOICES) {
    return `the inquiry has more than ${MAX_INQUIRY_CHOICES} choices`
  }
  const ids = new Set<string>()
  for (const item of value) {
    const problem = choiceProblem(item)
    if (problem !== undefined) return problem
    const id = (item as InquiryChoice).id
    if (ids.has(id)) return `the inquiry choice "${id}" is listed twice`
    ids.add(id)
  }
  return undefined
}

function contextProblem(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return "the inquiry context is not an object"
  const context = value as Partial<InquiryContext>
  if (
    context.entryId !== undefined &&
    (typeof context.entryId !== "string" || context.entryId === "")
  ) {
    return "the inquiry context has an empty entry id"
  }
  if (
    context.connectionId !== undefined &&
    (typeof context.connectionId !== "string" || context.connectionId === "")
  ) {
    return "the inquiry context has an empty connection id"
  }
  return undefined
}

export function inquiryRequestProblem(request: Omit<InquiryRequest, "owner">): string | undefined {
  if (typeof request.key !== "string" || request.key.trim() === "") {
    return "the inquiry key is empty"
  }
  const title = textProblem(request.title, "the inquiry title")
  if (title !== undefined) return title
  if (typeof request.body !== "string") return "the inquiry body is not text"
  const choices = choicesProblem(request.choices)
  if (choices !== undefined) return choices
  const ttl = inquiryTtlProblem(request.ttlMs)
  if (ttl !== undefined) return ttl
  const context = contextProblem(request.context)
  if (context !== undefined) return context
  if (!isConnectorJson(request.data)) return "the inquiry data is not JSON"
  return undefined
}

export function inquiryUpdateProblem(change: {
  readonly body: string
  readonly data: InquiryRequest["data"]
}): string | undefined {
  if (typeof change.body !== "string") return "the inquiry body is not text"
  if (!isConnectorJson(change.data)) return "the inquiry data is not JSON"
  return undefined
}

export type InquiryRefusal = Extract<InquiryAnswerResult, { readonly ok: false }>["reason"]

const REFUSAL_TEXTS: Readonly<Record<InquiryRefusal, ConnectorText>> = {
  "not-found": {
    en: "This question is no longer waiting for an answer.",
    ja: "この問い合わせは、もう答えを待っていません。",
  },
  closed: {
    en: "This question was already answered or has ended.",
    ja: "この問い合わせは、すでに答えが出たか終わっています。",
  },
  "unknown-choice": {
    en: "That answer is not one of the choices.",
    ja: "その答えは選択肢にありません。",
  },
  "no-owner": {
    en: "The plugin that asked this question is not running, so the answer cannot be used now.",
    ja: "この問い合わせをしたプラグインが動いていないため、今は答えられません。",
  },
}

export function inquiryRefusalText(reason: InquiryRefusal): ConnectorText {
  return REFUSAL_TEXTS[reason]
}
