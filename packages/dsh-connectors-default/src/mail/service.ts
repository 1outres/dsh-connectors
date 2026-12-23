import type { Context } from "@deepseek-ai/cordis"
import type { SenderApi } from "./host/senders/api"
import type { SenderLibrary } from "./host/senders/library"

export const MAIL_RUNTIME_SERVICE = "connectorDefaultMail"

export interface MailRuntime {
  readonly senders: SenderLibrary
  readonly api: SenderApi
  importPolicy(connectionId: string, policy: unknown): Promise<void>
}

export function mailRuntimeOf(ctx: Context): MailRuntime {
  const value = ctx.get(MAIL_RUNTIME_SERVICE) as MailRuntime | undefined
  if (value === undefined) {
    throw new Error(`the "${MAIL_RUNTIME_SERVICE}" service is not available; inject it`)
  }
  return value
}
