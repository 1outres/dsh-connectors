import type { Disposer } from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { WEB_SURFACE } from "../../shared/remote-contract"
import {
  SENDER_MATCH_KINDS,
  SENDER_UNKNOWNS,
  SENDER_VERDICTS,
  type SenderMatch,
  type SenderPolicyView,
  type SenderRuleChange,
  type SendersSnapshot,
} from "../../shared/senders"
import type { SenderApi } from "../senders/api"

export interface RemoteCaller {
  readonly kind: string
}

export interface SendersHandlerDeps {
  readonly api: Pick<SenderApi, "snapshot" | "setUnknown" | "putRules" | "removeRule">
  subscribe(listener: () => void): Disposer
}

export interface SendersHandlers {
  snapshot(caller: RemoteCaller | undefined): () => SendersSnapshot
  subscribe(listener: () => void): Disposer
  setUnknown(
    caller: RemoteCaller | undefined,
    connectionId: unknown,
    unknown: unknown,
  ): Promise<SenderPolicyView>
  putRules(
    caller: RemoteCaller | undefined,
    connectionId: unknown,
    rules: unknown,
  ): Promise<SenderPolicyView>
  removeRule(
    caller: RemoteCaller | undefined,
    connectionId: unknown,
    match: unknown,
  ): Promise<SenderPolicyView>
}

const MAX_ID = 256
const MAX_VALUE = 320
const MAX_RULES = 64

const connectionId = z.string().min(1).max(MAX_ID)
const unknownRule = z.enum(SENDER_UNKNOWNS)
const match = z.strictObject({
  kind: z.enum(SENDER_MATCH_KINDS),
  value: z.string().min(1).max(MAX_VALUE),
})
const rules = z
  .array(z.strictObject({ match, verdict: z.enum(SENDER_VERDICTS) }))
  .min(1)
  .max(MAX_RULES)

function parsed<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  throw new Error(`${what} is not valid: ${z.prettifyError(result.error)}`)
}

function requireOwner(caller: RemoteCaller | undefined): void {
  if (caller?.kind !== "owner") {
    throw new Error("only the owner of this DSH manages who may write to the mail accounts")
  }
}

export function createSendersHandlers(deps: SendersHandlerDeps): SendersHandlers {
  const accountOf = (caller: RemoteCaller | undefined, raw: unknown): string => {
    requireOwner(caller)
    return parsed(connectionId, raw, "the account")
  }
  return {
    snapshot(caller) {
      requireOwner(caller)
      return () => deps.api.snapshot()
    },
    subscribe: (listener) => deps.subscribe(listener),
    async setUnknown(caller, rawAccount, rawUnknown) {
      const account = accountOf(caller, rawAccount)
      return deps.api.setUnknown(account, parsed(unknownRule, rawUnknown, "the rule for others"))
    },
    async putRules(caller, rawAccount, rawRules) {
      const account = accountOf(caller, rawAccount)
      const changes: readonly SenderRuleChange[] = parsed(rules, rawRules, "the sender rules")
      return deps.api.putRules(account, changes, WEB_SURFACE)
    },
    async removeRule(caller, rawAccount, rawMatch) {
      const account = accountOf(caller, rawAccount)
      const chosen: SenderMatch = parsed(match, rawMatch, "the sender")
      return deps.api.removeRule(account, chosen)
    },
  }
}
