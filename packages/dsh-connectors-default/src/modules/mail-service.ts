import type { Context } from "@deepseek-ai/cordis"
import { type MailImports, mailRuntimeOf } from "../mail/service"

export type { MailImports } from "../mail/service"
export type {
  SenderMatch,
  SenderMatchKind,
  SenderPolicy,
  SenderRule,
  SenderRuleOrigin,
  SenderUnknown,
  SenderVerdict,
} from "../mail/shared/senders"

export function connectorDefaultMailOf(ctx: Context): MailImports {
  return mailRuntimeOf(ctx)
}
