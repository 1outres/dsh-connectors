export const CONNECTION_PROVIDER_FAILURE_CODES = [
  "unsupported-host",
  "missing-loader",
  "missing-pass",
  "missing-gpg",
  "missing-gpgconf",
  "bridge-start",
  "bridge-version",
  "bridge-install",
  "bridge-setup",
  "bridge-busy",
  "bridge-ports",
  "bridge-keychain",
  "bridge-update",
  "bridge-stopped",
  "bridge-missing",
  "bridge-prepare",
] as const

export type ConnectionProviderFailureCode = (typeof CONNECTION_PROVIDER_FAILURE_CODES)[number]

export type ProtonReadiness =
  | { readonly state: "preparing"; readonly step?: string }
  | { readonly state: "ready" }
  | {
      readonly state: "failed"
      readonly code: ConnectionProviderFailureCode
      readonly reason: string
    }
