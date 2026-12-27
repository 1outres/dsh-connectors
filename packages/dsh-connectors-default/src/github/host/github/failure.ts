export type GitHubFailure =
  | { readonly kind: "rejected"; readonly status: number }
  | {
      readonly kind: "forbidden"
      readonly status: number
      readonly reason: "permission" | "sso" | "archived" | "protected" | "other"
      readonly message: string
      readonly acceptedPermissions?: string
    }
  | {
      readonly kind: "notifications"
      readonly status: number
      readonly tokenKind: "classic" | "fine-grained" | "unknown"
    }
  | { readonly kind: "not-found"; readonly status: number; readonly message: string }
  | { readonly kind: "not-mergeable"; readonly status: number; readonly message: string }
  | { readonly kind: "conflict"; readonly status: number; readonly message: string }
  | { readonly kind: "invalid"; readonly status: number; readonly messages: readonly string[] }
  | {
      readonly kind: "limited"
      readonly status: number
      readonly retryAfterSeconds?: number
      readonly resetAt?: number
    }
  | { readonly kind: "redirected"; readonly status: number; readonly location?: string }
  | { readonly kind: "unreadable"; readonly status: number; readonly message?: string }
  | { readonly kind: "too-large"; readonly limit: number }
  | { readonly kind: "failed"; readonly status: number; readonly message: string }
  | { readonly kind: "unexpected"; readonly path: string; readonly problem: string }

export const NOTIFICATIONS_FINE_GRAINED =
  "GitHub notifications need a classic personal access token with the notifications (or repo) scope. A fine-grained personal access token cannot use the Notifications API."

export const NOTIFICATIONS_CLASSIC =
  "This classic personal access token cannot use GitHub notifications. Add the notifications (or repo) scope to it, or connect a token that has that scope."

export const NOTIFICATIONS_UNKNOWN =
  "GitHub notifications need a classic personal access token with the notifications (or repo) scope. Fine-grained personal access tokens and classic tokens without that scope cannot use the Notifications API."

const sentences = (messages: readonly string[]) => messages.join("; ")

function later(seconds: number | undefined): string {
  return seconds === undefined ? "Try again later." : `Try again in ${seconds} seconds.`
}

function when(resetAt: number | undefined): string {
  return resetAt === undefined
    ? "Try again later."
    : `Try again after ${new Date(resetAt * 1000).toISOString()}.`
}

type ForbiddenFailure = Extract<GitHubFailure, { kind: "forbidden" }>

function forbiddenMessage(failure: ForbiddenFailure): string {
  switch (failure.reason) {
    case "permission":
      return failure.acceptedPermissions === undefined
        ? `This token lacks the permission GitHub requires for this request (HTTP ${failure.status}): ${failure.message}.`
        : `This token lacks the permission GitHub requires for this request. It needs: ${failure.acceptedPermissions}.`
    case "sso":
      return "GitHub requires SSO authorization for this organization. Authorize the token for the organization on GitHub, then try again."
    case "archived":
      return "This repository is archived, so it is read-only."
    case "protected":
      return `GitHub refused this change because of branch protection (HTTP ${failure.status}): ${failure.message}.`
    case "other":
      return failure.message === ""
        ? `GitHub refused this request (HTTP ${failure.status}).`
        : `GitHub refused this request (HTTP ${failure.status}): ${failure.message}.`
  }
}

function notificationsMessage(kind: "classic" | "fine-grained" | "unknown"): string {
  switch (kind) {
    case "fine-grained":
      return NOTIFICATIONS_FINE_GRAINED
    case "classic":
      return NOTIFICATIONS_CLASSIC
    case "unknown":
      return NOTIFICATIONS_UNKNOWN
  }
}

export function describeFailure(failure: GitHubFailure): string {
  switch (failure.kind) {
    case "rejected":
      return `GitHub did not accept the token (HTTP ${failure.status}). The token may be wrong, expired, or revoked. Connect it again in the connector settings.`
    case "forbidden":
      return forbiddenMessage(failure)
    case "notifications":
      return notificationsMessage(failure.tokenKind)
    case "not-found":
      return "GitHub did not find it, or this token cannot see it."
    case "not-mergeable":
      return failure.message === ""
        ? "GitHub could not merge this pull request (HTTP 405). It may have conflicts, missing required checks, or branch protection."
        : `GitHub could not merge this pull request (HTTP 405): ${failure.message}.`
    case "conflict":
      return failure.message === ""
        ? "GitHub reported a conflict (HTTP 409). Read it again, then try."
        : `GitHub reported a conflict (HTTP 409): ${failure.message}.`
    case "invalid":
      return `GitHub refused the input (HTTP ${failure.status}): ${sentences(failure.messages)}.`
    case "limited":
      return failure.retryAfterSeconds !== undefined
        ? `GitHub is limiting requests. ${later(failure.retryAfterSeconds)}`
        : failure.resetAt !== undefined
          ? `GitHub's rate limit is reached. ${when(failure.resetAt)}`
          : "GitHub is busy or rate limiting. Try again later."
    case "redirected":
      return `GitHub answered with a redirect (HTTP ${failure.status}) to ${failure.location ?? "no address"}. Check the GitHub API URL of this account.`
    case "unreadable":
      return `GitHub answered HTTP ${failure.status} without JSON it could read.`
    case "too-large":
      return `GitHub's answer was larger than ${failure.limit / 1024 / 1024} MiB; ask for less (a smaller limit).`
    case "failed": {
      const text =
        failure.message === ""
          ? `GitHub answered HTTP ${failure.status}.`
          : `GitHub answered HTTP ${failure.status}: ${failure.message}.`
      return failure.status >= 500
        ? `${text} Try again later; GitHub may be having a temporary problem.`
        : text
    }
    case "unexpected":
      return `GitHub's answer to ${failure.path} did not have the expected shape: ${failure.problem}.`
  }
}

export class GitHubError extends Error {
  override readonly name = "GitHubError"
  constructor(readonly failure: GitHubFailure) {
    super(describeFailure(failure))
  }
}
