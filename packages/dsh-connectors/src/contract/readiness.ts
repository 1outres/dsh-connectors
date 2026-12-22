import type { Disposer } from "./json"
import type { TargetRef } from "./targets"

export const UNAVAILABLE_CAUSES = ["blocked", "accounts", "consent", "environment"] as const

export type UnavailableCause = (typeof UNAVAILABLE_CAUSES)[number]

export type PreparationStage =
  | {
      readonly kind: "requirements"
      readonly connectors: readonly string[]
      readonly since: number
    }
  | { readonly kind: "queued"; readonly since: number }
  | { readonly kind: "running"; readonly step?: string; readonly since: number }

export type ConnectorReadiness =
  | { readonly state: "disabled" }
  | { readonly state: "unavailable"; readonly cause: UnavailableCause; readonly reason: string }
  | { readonly state: "preparing"; readonly since: number; readonly stage: PreparationStage }
  | { readonly state: "ready"; readonly since: number }
  | {
      readonly state: "failed"
      readonly reason: string
      readonly at: number
      readonly retryAt?: number
    }

export interface ProcessConsentRequest {
  readonly entryId: string
  readonly digest: string
  readonly argv: readonly string[]
  readonly cwd?: string
  readonly envKeys: readonly string[]
}

export interface ConnectorConsents {
  pending(): readonly ProcessConsentRequest[]
  granted(entryId: string, digest: string): boolean
  grant(entryId: string, digest: string): Promise<void>
  revoke(entryId: string): Promise<void>
  subscribe(listener: () => void): Disposer
}

export interface ConnectorReadinessView {
  readiness(target: TargetRef, entryId: string): ConnectorReadiness
  retry(target: TargetRef, entryId: string): Promise<void>
  subscribe(listener: (target: TargetRef, entryId: string) => void): Disposer
}
