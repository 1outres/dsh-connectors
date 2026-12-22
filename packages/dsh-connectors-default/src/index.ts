import type { Context } from "@deepseek-ai/cordis"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import { registerSendersRemote, type TypertRegistry } from "./mail/host/remote/registration"
import { createSendersHandlers } from "./mail/host/remote/senders"
import { SendersRemoteService } from "./mail/remote/services"
import { MAIL_RUNTIME_SERVICE, mailRuntimeOf } from "./mail/service"

export const name = "connector-default"

export const inject = ["connectorHub", MAIL_RUNTIME_SERVICE, "typert"]

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  const mail = mailRuntimeOf(ctx)
  const { typert } = ctx as unknown as { readonly typert: TypertRegistry }
  ctx.effect(() => registerSendersRemote(typert), "connector-default: sender Remote contract")
  new SendersRemoteService(
    ctx,
    createSendersHandlers({
      api: mail.api,
      subscribe(listener) {
        const offs = [mail.senders.subscribe(listener), hub.accounts.subscribe(listener)]
        return () => {
          for (const off of offs) off()
        }
      },
    }),
  )
}
