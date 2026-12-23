import type { Context } from "@deepseek-ai/cordis"
import type { SenderApi } from "./host/senders/api"
import type { SenderLibrary } from "./host/senders/library"
import type { SenderPolicy } from "./shared/senders"

export const MAIL_RUNTIME_SERVICE = "connectorDefaultMail"

export interface MailImports {
  importPolicy(connectionId: string, policy: SenderPolicy): Promise<void>
}

export interface MailRuntime extends MailImports {
  readonly senders: SenderLibrary
  readonly api: SenderApi
}

export function mailRuntimeOf(ctx: Context): MailRuntime {
  const value = ctx.get(MAIL_RUNTIME_SERVICE) as MailRuntime | undefined
  if (value === undefined) {
    throw new Error(`the "${MAIL_RUNTIME_SERVICE}" service is not available; inject it`)
  }
  return value
}
