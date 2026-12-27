import type { ConnectorText } from "@loutres/dsh-connectors/contract"

export type NotionFailure =
  | {
      readonly kind: "rejected"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly requestId?: string
    }
  | {
      readonly kind: "denied"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly requestId?: string
    }
  | {
      readonly kind: "not-found"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly requestId?: string
    }
  | {
      readonly kind: "invalid"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly requestId?: string
    }
  | {
      readonly kind: "row-limit"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly requestId?: string
    }
  | {
      readonly kind: "conflict"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly requestId?: string
    }
  | {
      readonly kind: "limited"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly retryAfterSeconds: number | undefined
      readonly reason: string | undefined
      readonly requestId?: string
    }
  | {
      readonly kind: "unavailable"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly retryAfterSeconds: number | undefined
      readonly retryGuidance: readonly string[] | undefined
      readonly requestId?: string
    }
  | {
      readonly kind: "failed"
      readonly status: number
      readonly code: string
      readonly message: string
      readonly requestId?: string
    }
  | { readonly kind: "unexpected"; readonly method: string; readonly problem: string }
  | { readonly kind: "too-large"; readonly limit: number }

const requestNote = (failure: { readonly requestId?: string }) =>
  failure.requestId === undefined ? "" : ` (request ${failure.requestId})`

const waitText = (seconds: number | undefined) =>
  seconds === undefined ? "" : ` Try again in ${seconds} seconds.`

export function describeFailure(failure: NotionFailure): string {
  switch (failure.kind) {
    case "rejected":
      return `Notion did not accept the token (HTTP 401: ${failure.message}). The user must enter the token again in the Connectors settings.${requestNote(failure)}`
    case "denied":
      return `Notion refused this request (HTTP 403: ${failure.message}). The connection may lack a capability or access, or the workspace may be at its block limit.${requestNote(failure)}`
    case "not-found":
      return `Notion could not find this item, or it is not shared with the connection (HTTP 404: ${failure.message}). Share the page or database with the connection.${requestNote(failure)}`
    case "invalid":
      return `Notion could not accept the request: ${failure.message}${requestNote(failure)}`
    case "row-limit":
      return `Notion refused the request because of a row limit: ${failure.message} Make the query smaller.${requestNote(failure)}`
    case "conflict":
      return `Notion found a conflict (HTTP 409: ${failure.message}). Read the item again, then try again.${requestNote(failure)}`
    case "limited":
      return `Notion rate-limited this request (HTTP ${failure.status}: ${failure.message})${failure.reason === undefined ? "" : ` [${failure.reason}]`}.${waitText(failure.retryAfterSeconds)}${requestNote(failure)}`
    case "unavailable":
      return `Notion is temporarily unavailable (HTTP ${failure.status}: ${failure.message}).${waitText(failure.retryAfterSeconds)}${failure.retryGuidance === undefined ? "" : ` ${failure.retryGuidance.join(" ")}`}${requestNote(failure)}`
    case "failed":
      return `Notion failed the request (HTTP ${failure.status}: ${failure.message}).${requestNote(failure)}`
    case "unexpected":
      return `Notion's answer to ${failure.method} did not have the expected shape: ${failure.problem}`
    case "too-large":
      return `Notion's answer was larger than ${failure.limit / 1024 / 1024} MiB. Ask for less.`
  }
}

export function refusalOf(failure: NotionFailure): ConnectorText {
  switch (failure.kind) {
    case "rejected":
      return {
        en: `Notion did not accept the token: ${failure.message}`,
        ja: `Notion がトークンを受け付けませんでした（${failure.message}）。`,
      }
    case "denied":
      return {
        en: `Notion refused the token: ${failure.message}`,
        ja: `Notion がトークンを断りました（${failure.message}）。`,
      }
    case "invalid":
    case "row-limit":
    case "conflict":
    case "failed":
    case "limited":
    case "unavailable":
      return {
        en: `Notion could not check the token (HTTP ${failure.status}: ${failure.message}).`,
        ja: `Notion がトークンを確かめられませんでした（HTTP ${failure.status}、${failure.message}）。`,
      }
    case "not-found":
      return {
        en: "This URL did not answer like Notion.",
        ja: "このURLは Notion の応答を返しませんでした。",
      }
    case "unexpected":
      return {
        en: "Notion did not answer with the expected shape while checking the token.",
        ja: "Notion がトークンを確かめるときに、想定と違う応答を返しました。",
      }
    case "too-large":
      return {
        en: "Notion's answer was too large for the token check.",
        ja: "トークンを確かめるときの Notion の応答が大きすぎました。",
      }
  }
}

export class NotionError extends Error {
  override readonly name = "NotionError"
  constructor(readonly failure: NotionFailure) {
    super(describeFailure(failure))
  }
}
