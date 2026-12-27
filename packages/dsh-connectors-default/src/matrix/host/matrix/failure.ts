export type MatrixFailure =
  | {
      readonly kind: "rejected"
      readonly status: number
      readonly errcode: string
      readonly message: string
    }
  | {
      readonly kind: "forbidden"
      readonly status: number
      readonly errcode: string
      readonly message: string
    }
  | {
      readonly kind: "not-found"
      readonly status: number
      readonly errcode: string
      readonly message: string
    }
  | {
      readonly kind: "unsupported"
      readonly status: number
      readonly errcode: string
      readonly message: string
    }
  | {
      readonly kind: "invalid"
      readonly status: number
      readonly errcode: string
      readonly message: string
    }
  | {
      readonly kind: "duplicate"
      readonly status: number
      readonly errcode: string
      readonly message: string
    }
  | {
      readonly kind: "limited"
      readonly status: number
      readonly errcode: string
      readonly message: string
      readonly retryAfterSeconds?: number
      readonly retryAfterMs?: number
    }
  | {
      readonly kind: "too-large"
      readonly status?: number
      readonly errcode?: string
      readonly message?: string
      readonly limit?: number
    }
  | {
      readonly kind: "failed"
      readonly status: number
      readonly errcode: string
      readonly message: string
      readonly retryAfterSeconds?: number
      readonly retryAfterMs?: number
    }
  | { readonly kind: "redirected"; readonly status: number; readonly location?: string }
  | { readonly kind: "unreadable"; readonly status: number }
  | { readonly kind: "unexpected"; readonly path: string; readonly problem: string }

export function waitSecondsOf(failure: MatrixFailure): number | undefined {
  if (failure.kind !== "limited" && failure.kind !== "failed") return undefined
  if (failure.retryAfterSeconds !== undefined) return failure.retryAfterSeconds
  if (failure.retryAfterMs === undefined) return undefined
  return Math.max(0, Math.ceil(failure.retryAfterMs / 1000))
}

function withMessage(text: string, message: string | undefined): string {
  const clean = message?.trim().replace(/[.。]+$/u, "") ?? ""
  return clean === "" ? text : `${text}: ${clean}`
}

function waitText(failure: MatrixFailure): string {
  const seconds = waitSecondsOf(failure)
  return seconds === undefined ? " Try again later." : ` Try again in ${seconds} seconds.`
}

export function describeFailure(failure: MatrixFailure): string {
  switch (failure.kind) {
    case "rejected":
      return `${withMessage(`Matrix did not accept the access token (HTTP ${failure.status})`, failure.message)}. Enter a new access token.`
    case "forbidden":
      return `${withMessage(`Matrix refused this (HTTP ${failure.status})`, failure.message)}.`
    case "not-found":
      return `${withMessage(`Matrix could not find it (HTTP ${failure.status})`, failure.message)}.`
    case "unsupported":
      return `${withMessage(`The homeserver does not support this operation (HTTP ${failure.status})`, failure.message)}. It may be older than Matrix v1.12.`
    case "invalid":
      return `${withMessage(`Matrix did not accept the request (HTTP ${failure.status})`, failure.message)}.`
    case "duplicate":
      return "You already gave this reaction."
    case "limited":
      return `Matrix is busy (rate limited).${waitText(failure)}`
    case "too-large":
      if (failure.limit !== undefined) {
        return `Matrix's answer was larger than ${failure.limit / 1024 / 1024} MiB. Ask for less.`
      }
      return `${withMessage(`The request is too large for Matrix${failure.status === undefined ? "" : ` (HTTP ${failure.status})`}`, failure.message)}.`
    case "failed":
      return `${withMessage(`Matrix could not do this (HTTP ${failure.status})`, failure.message)}.${waitText(failure)}`
    case "redirected":
      return `The homeserver URL forwards to ${failure.location ?? "another address"}. Enter that URL instead.`
    case "unreadable":
      return `Matrix answered HTTP ${failure.status} without an error it could read.`
    case "unexpected":
      return `Matrix's answer to ${failure.path} did not have the expected shape: ${failure.problem}.`
  }
}

export class MatrixError extends Error {
  override readonly name = "MatrixError"
  constructor(readonly failure: MatrixFailure) {
    super(describeFailure(failure))
  }
}
