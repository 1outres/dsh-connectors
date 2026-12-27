export type MattermostFailure =
  | { readonly kind: "rejected"; readonly status: number }
  | { readonly kind: "forbidden"; readonly status: number; readonly message?: string }
  | { readonly kind: "not-found"; readonly status: number }
  | { readonly kind: "conflict"; readonly status: number; readonly message?: string }
  | { readonly kind: "invalid"; readonly status: number; readonly messages: readonly string[] }
  | { readonly kind: "too-large"; readonly status: number; readonly message?: string }
  | {
      readonly kind: "limited"
      readonly status: number
      readonly retryAfterSeconds: number | undefined
      readonly message?: string
    }
  | { readonly kind: "redirected"; readonly status: number; readonly location: string | undefined }
  | { readonly kind: "failed"; readonly status: number; readonly messages: readonly string[] }
  | { readonly kind: "unreadable"; readonly status: number }
  | { readonly kind: "too-large-response"; readonly limit: number }
  | { readonly kind: "unexpected"; readonly path: string; readonly problem: string }

const later = (seconds: number | undefined) =>
  seconds === undefined ? "Try again later." : `Try again in ${seconds} seconds.`

const sentences = (messages: readonly string[]) => messages.join("; ")

function sizeOf(bytes: number): string {
  const mebibytes = bytes / 1024 / 1024
  return Number.isInteger(mebibytes) ? `${mebibytes} MiB` : `${bytes} bytes`
}

export function describeFailure(failure: MattermostFailure): string {
  switch (failure.kind) {
    case "rejected":
      return `Mattermost did not accept the token (HTTP ${failure.status}). The user must enter a new token in the Connectors settings.`
    case "forbidden":
      return failure.message === undefined || failure.message === ""
        ? "Mattermost: this account cannot do this, or its role does not allow it."
        : `Mattermost: this account cannot do this, or its role does not allow it (${failure.message}).`
    case "not-found":
      return "Mattermost: not found, or this account cannot see it."
    case "conflict":
      return failure.message === undefined || failure.message === ""
        ? "Mattermost: the request conflicts with the current state. Read it again, then try."
        : `Mattermost: the request conflicts with the current state (${failure.message}). Read it again, then try.`
    case "invalid":
      return failure.messages.length === 0
        ? `Mattermost answered HTTP ${failure.status}.`
        : `Mattermost: ${sentences(failure.messages)}`
    case "too-large":
      return failure.message === undefined || failure.message === ""
        ? "Mattermost refused the file because it is larger than its limit."
        : `Mattermost refused the file because it is larger than its limit (${failure.message}).`
    case "limited":
      return failure.status === 429
        ? `Mattermost: too many requests. ${later(failure.retryAfterSeconds)}`
        : `Mattermost: the server is busy. ${later(failure.retryAfterSeconds)}`
    case "redirected":
      return `Mattermost answered with a redirect (HTTP ${failure.status}) to ${failure.location ?? "no address"}. Check the server URL of this account.`
    case "failed":
      return failure.messages.length === 0
        ? `Mattermost answered HTTP ${failure.status}.`
        : `Mattermost: ${sentences(failure.messages)}`
    case "unreadable":
      return `Mattermost answered HTTP ${failure.status} without JSON it could read.`
    case "too-large-response":
      return `Mattermost's answer was larger than ${sizeOf(failure.limit)}; ask for less (a smaller limit).`
    case "unexpected":
      return `Mattermost's answer to ${failure.path} did not have the expected shape: ${failure.problem}.`
  }
}

export class MattermostError extends Error {
  override readonly name = "MattermostError"
  constructor(readonly failure: MattermostFailure) {
    super(describeFailure(failure))
  }
}
