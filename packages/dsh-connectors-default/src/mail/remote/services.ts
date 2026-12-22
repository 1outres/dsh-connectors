import type { Context } from "@deepseek-ai/cordis"
import { Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol"
import { watchStream } from "../host/remote/registration"
import type { RemoteCaller, SendersHandlers } from "../host/remote/senders"
import { SENDERS_REMOTE, type SendersRemoteApi } from "../shared/remote-contract"
import type {
  SenderMatch,
  SenderPolicyView,
  SenderRuleChange,
  SendersSnapshot,
  SenderUnknown,
} from "../shared/senders"

const callerOf = (ctx: Context): RemoteCaller | undefined => ctx.invocation?.peer.principal

const HANDLERS = Symbol(SENDERS_REMOTE)

export class SendersRemoteService extends TypertRemoteService implements SendersRemoteApi {
  [HANDLERS]: SendersHandlers

  constructor(ctx: Context, handlers: SendersHandlers) {
    super(ctx, SENDERS_REMOTE)
    this[HANDLERS] = handlers
  }

  @Remote({ mode: "stream" })
  async *watch(signal?: AbortSignal): AsyncIterable<SendersSnapshot> {
    const handlers = this[HANDLERS]
    yield* watchStream(handlers.snapshot(callerOf(this.ctx)), handlers.subscribe, signal)
  }

  @Remote
  setUnknown(connectionId: string, unknown: SenderUnknown): Promise<SenderPolicyView> {
    return this[HANDLERS].setUnknown(callerOf(this.ctx), connectionId, unknown)
  }

  @Remote
  putRules(connectionId: string, rules: readonly SenderRuleChange[]): Promise<SenderPolicyView> {
    return this[HANDLERS].putRules(callerOf(this.ctx), connectionId, rules)
  }

  @Remote
  removeRule(connectionId: string, match: SenderMatch): Promise<SenderPolicyView> {
    return this[HANDLERS].removeRule(callerOf(this.ctx), connectionId, match)
  }
}
