export type ScrapboxFailure =
  | {
      readonly kind: "unauthorized"
      readonly status: number
      readonly code: string | undefined
      readonly message: string
    }
  | {
      readonly kind: "forbidden"
      readonly status: number
      readonly code: string | undefined
      readonly message: string
    }
  | {
      readonly kind: "not-found"
      readonly status: number
      readonly code: string | undefined
      readonly message: string
    }
  | { readonly kind: "not-fast-forward"; readonly status: number; readonly message: string }
  | { readonly kind: "duplicate-title"; readonly status: number; readonly message: string }
  | { readonly kind: "invalid-changes"; readonly status: number; readonly message: string }
  | { readonly kind: "too-large"; readonly status: number; readonly message: string }
  | { readonly kind: "too-large-response"; readonly limit: number }
  | {
      readonly kind: "limited"
      readonly status: number
      readonly retryAfterSeconds: number | undefined
      readonly message: string
    }
  | {
      readonly kind: "failed"
      readonly status: number
      readonly code: string | undefined
      readonly message: string
      readonly retryAfterSeconds: number | undefined
    }
  | { readonly kind: "redirected"; readonly status: number; readonly location: string | undefined }
  | { readonly kind: "unreadable"; readonly status: number }
  | { readonly kind: "unexpected"; readonly problem: string }
  | { readonly kind: "network"; readonly message: string }
  | {
      readonly kind: "request-too-large"
      readonly bytes: number
      readonly limit: number
    }

const later = (seconds: number | undefined) =>
  seconds === undefined ? "Try again later." : `Try again in ${seconds} seconds.`

export function describeFailure(failure: ScrapboxFailure): string {
  switch (failure.kind) {
    case "unauthorized":
      return "Cosense did not accept the token. Connect the account again with a new Personal Access Token."
    case "forbidden":
      return "This Cosense account cannot use this project."
    case "not-found":
      return "Cosense could not find that page or project."
    case "not-fast-forward":
      return "The page changed since it was read. Read it again."
    case "duplicate-title":
      return "A page with this title already exists."
    case "invalid-changes":
      return "Cosense could not apply this change. A line may be gone; read the page again."
    case "too-large":
      return "This change is too large for the Cosense AI edit API (100 KiB limit)."
    case "too-large-response":
      return `Cosense's answer was larger than ${failure.limit / 1024 / 1024} MiB.`
    case "limited":
      return `Cosense is busy. ${later(failure.retryAfterSeconds)}`
    case "failed":
      return `Cosense returned an error (HTTP ${failure.status})${failure.message === "" ? "" : `: ${failure.message}`}. ${later(failure.retryAfterSeconds)}`
    case "redirected":
      return "Cosense redirected the request to another address."
    case "unreadable":
      return `Cosense answered HTTP ${failure.status} with something this connector cannot read.`
    case "unexpected":
      return `Cosense's answer did not have the expected shape: ${failure.problem}`
    case "network":
      return `Could not reach Cosense: ${failure.message}`
    case "request-too-large":
      return `The change is ${failure.bytes} bytes. Cosense takes at most ${failure.limit} bytes.`
  }
}

export class ScrapboxError extends Error {
  override readonly name = "ScrapboxError"
  constructor(readonly failure: ScrapboxFailure) {
    super(describeFailure(failure))
  }
}
