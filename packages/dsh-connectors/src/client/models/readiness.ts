import type { ConnectorReadiness, UnavailableCause } from "../../contract"

export type ReadinessFix =
  | { readonly kind: "retry" }
  | { readonly kind: "accounts"; readonly signIn: boolean }
  | { readonly kind: "consent" }
  | { readonly kind: "none" }

export type ReadinessDetail =
  | { readonly kind: "reason"; readonly reason: string }
  | { readonly kind: "accounts" }
  | { readonly kind: "consent" }
  | { readonly kind: "hint" }

export function readinessFix(readiness: ConnectorReadiness, hasAccounts: boolean): ReadinessFix {
  if (readiness.state === "failed") return { kind: "retry" }
  if (readiness.state !== "unavailable") return { kind: "none" }
  switch (readiness.cause) {
    case "accounts":
      return { kind: "accounts", signIn: !hasAccounts }
    case "consent":
      return { kind: "consent" }
    case "blocked":
    case "environment":
      return { kind: "none" }
  }
}

function unavailableDetail(cause: UnavailableCause, reason: string): ReadinessDetail {
  switch (cause) {
    case "accounts":
      return { kind: "accounts" }
    case "consent":
      return { kind: "consent" }
    case "blocked":
    case "environment":
      return { kind: "reason", reason }
  }
}

export function readinessDetail(readiness: ConnectorReadiness): ReadinessDetail {
  if (readiness.state === "failed") return { kind: "reason", reason: readiness.reason }
  if (readiness.state === "unavailable") return unavailableDetail(readiness.cause, readiness.reason)
  return { kind: "hint" }
}

export function showsReadinessGroup(readiness: ConnectorReadiness | undefined): boolean {
  if (readiness === undefined) return false
  if (readiness.state === "ready" || readiness.state === "disabled") return false
  return !(readiness.state === "unavailable" && readiness.cause === "blocked")
}

export const REVEAL_TARGET = {
  accounts: "[data-dshc-accounts]",
  consent: "[data-dshc-consent]",
} as const

export function reveal(from: Element, selector: string): void {
  const page = from.closest(".dshc-page")
  const target = page?.querySelector<HTMLElement>(selector)
  if (target === null || target === undefined) return
  target.scrollIntoView({ block: "center", behavior: "smooth" })
  target.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus()
}
