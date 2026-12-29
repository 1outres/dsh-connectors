import type { CloudflareApiError } from "./answers"

export type CloudflareFailure =
  | {
      readonly kind: "rejected"
      readonly status: number
      readonly errors: readonly CloudflareApiError[]
    }
  | {
      readonly kind: "forbidden"
      readonly status: number
      readonly errors: readonly CloudflareApiError[]
    }
  | {
      readonly kind: "not-found"
      readonly status: number
      readonly errors: readonly CloudflareApiError[]
    }
  | {
      readonly kind: "conflict"
      readonly status: number
      readonly errors: readonly CloudflareApiError[]
    }
  | {
      readonly kind: "invalid"
      readonly status: number
      readonly errors: readonly CloudflareApiError[]
    }
  | {
      readonly kind: "limited"
      readonly status: number
      readonly errors: readonly CloudflareApiError[]
      readonly retryAfterSeconds?: number
    }
  | {
      readonly kind: "server"
      readonly status: number
      readonly errors: readonly CloudflareApiError[]
    }
  | {
      readonly kind: "failed"
      readonly status: number
      readonly errors: readonly CloudflareApiError[]
    }
  | { readonly kind: "redirected"; readonly status: number; readonly location?: string }
  | { readonly kind: "unreadable"; readonly status: number }
  | { readonly kind: "too-large"; readonly limit: number }
  | {
      readonly kind: "unexpected"
      readonly status: number
      readonly path: string
      readonly problem: string
    }

const detailOf = (errors: readonly CloudflareApiError[]): string =>
  errors.length === 0
    ? ""
    : `: ${errors.map((error) => `[${error.code}] ${error.message}`).join("; ")}`

const tokenRefused = (status: number, errors: readonly CloudflareApiError[]): boolean =>
  status === 401 || errors.some((error) => error.code === 9109)

export function describeFailure(failure: CloudflareFailure): string {
  switch (failure.kind) {
    case "rejected":
      return `Cloudflare did not accept the token (HTTP 401${detailOf(failure.errors)}). Create a new user API token and connect the account again.`
    case "forbidden":
      return tokenRefused(failure.status, failure.errors)
        ? `Cloudflare did not accept the token (HTTP ${failure.status}${detailOf(failure.errors)}). Create a new user API token and connect the account again.`
        : `Cloudflare refused this (HTTP ${failure.status}${detailOf(failure.errors)}). The token may lack the permission this needs, or the resource may be outside the token's scope.`
    case "not-found":
      return `Cloudflare did not find it (HTTP 404${detailOf(failure.errors)}).`
    case "conflict":
      return `Cloudflare reported a conflict (HTTP 409${detailOf(failure.errors)}). Read the current value again, then try again.`
    case "invalid":
      return `Cloudflare rejected the input (HTTP ${failure.status}${detailOf(failure.errors)}).`
    case "limited": {
      const wait =
        failure.retryAfterSeconds === undefined
          ? ""
          : ` Try again in ${failure.retryAfterSeconds} seconds.`
      return `Cloudflare is busy (HTTP ${failure.status}${detailOf(failure.errors)}).${wait}`
    }
    case "server":
      return `Cloudflare answered HTTP ${failure.status}${detailOf(failure.errors)}. Try again later.`
    case "failed":
      return `Cloudflare reported an error (HTTP ${failure.status}${detailOf(failure.errors)}).`
    case "redirected":
      return `Cloudflare answered with a redirect (HTTP ${failure.status}) to ${failure.location ?? "no address"}.`
    case "unreadable":
      return `Cloudflare answered HTTP ${failure.status} without an error it could read.`
    case "too-large":
      return `Cloudflare's answer was larger than ${failure.limit / 1024 / 1024} MiB; ask for less (a smaller page or a smaller value).`
    case "unexpected":
      return `Cloudflare's answer to ${failure.path} (HTTP ${failure.status}) did not have the expected shape: ${failure.problem}.`
  }
}

export class CloudflareError extends Error {
  override readonly name = "CloudflareError"

  constructor(readonly failure: CloudflareFailure) {
    super(describeFailure(failure))
  }
}
