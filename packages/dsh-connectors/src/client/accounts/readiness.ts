import type { ConnectionProviderFailureCode } from "../../contract"
import type { Translate } from "../dsh"

export function providerFailureText(t: Translate, code: ConnectionProviderFailureCode): string {
  return t(`readiness.failure.${code}`)
}
