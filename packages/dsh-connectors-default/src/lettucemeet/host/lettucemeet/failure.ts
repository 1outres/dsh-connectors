export type LettuceMeetFailure =
  | { readonly kind: "unauthenticated"; readonly status: number }
  | { readonly kind: "forbidden"; readonly status: number }
  | { readonly kind: "not-found"; readonly subject: string }
  | { readonly kind: "invalid"; readonly status: number; readonly messages: readonly string[] }
  | {
      readonly kind: "limited"
      readonly status: number
      readonly retryAfterSeconds: number | undefined
    }
  | { readonly kind: "busy"; readonly status: number }
  | { readonly kind: "too-large"; readonly limit: number }
  | { readonly kind: "unexpected"; readonly path: string; readonly problem: string }

function sentences(messages: readonly string[]): string {
  const text = messages
    .map((message) => message.replace(/\s+/gu, " ").trim())
    .filter((message) => message !== "")
    .join("; ")
  return text.length > 800 ? `${text.slice(0, 800)}...` : text
}

function later(seconds: number | undefined): string {
  return seconds === undefined ? "Try again later." : `Try again in ${seconds} seconds.`
}

export function describeFailure(failure: LettuceMeetFailure): string {
  switch (failure.kind) {
    case "unauthenticated":
      return `LettuceMeet did not accept the session token (HTTP ${failure.status}). Sign in at lettucemeet.com again and reconnect this account in Connectors settings.`
    case "forbidden":
      return `LettuceMeet refused this action for this account (HTTP ${failure.status}).`
    case "not-found":
      return `LettuceMeet has no ${failure.subject}.`
    case "invalid":
      return failure.messages.length === 0
        ? `LettuceMeet answered HTTP ${failure.status} with an error.`
        : `LettuceMeet: ${sentences(failure.messages)}`
    case "limited":
      return failure.status === 429
        ? `LettuceMeet has too many requests now. ${later(failure.retryAfterSeconds)}`
        : `LettuceMeet is busy now. ${later(failure.retryAfterSeconds)}`
    case "busy":
      return `LettuceMeet could not answer (HTTP ${failure.status}). Try again later.`
    case "too-large":
      return `LettuceMeet's answer was larger than ${failure.limit / 1024 / 1024} MiB. Read the poll on lettucemeet.com instead.`
    case "unexpected":
      return `LettuceMeet's answer to ${failure.path} did not have the expected shape: ${failure.problem}.`
  }
}

export class LettuceMeetError extends Error {
  override readonly name = "LettuceMeetError"

  constructor(readonly failure: LettuceMeetFailure) {
    super(describeFailure(failure))
  }
}
