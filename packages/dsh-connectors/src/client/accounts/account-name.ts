import type { ConnectionProviderView } from "../../contract"

export type AccountNameRule = "none" | "optional" | "required"

export interface NamedSignIn {
  readonly provider: Pick<ConnectionProviderView, "identity" | "method">
  readonly connectionId?: string
}

export function accountNameRule(signIn: NamedSignIn): AccountNameRule {
  if (signIn.connectionId !== undefined) return "none"
  if (signIn.provider.identity === "named") return "required"
  switch (signIn.provider.method.kind) {
    case "oauth":
    case "managed":
      return "none"
    case "credential":
    case "secret":
      return "optional"
  }
}

export const accountNameMissing = (rule: AccountNameRule, name: string): boolean =>
  rule === "required" && name.trim() === ""

export function labelOf(name: string): { readonly label?: string } {
  const label = name.trim()
  return label === "" ? {} : { label }
}
