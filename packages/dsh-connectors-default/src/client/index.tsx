import { ENTRY_SECTION_SLOT } from "@loutres/dsh-connectors/client"
import { GMAIL_CONNECTOR } from "../google/shared/connectors"
import { PROTON_CONNECTOR } from "../proton/shared/proton"
import type { ClientContext } from "./dsh"
import { createSendersClient } from "./feed"
import { en, ja } from "./i18n"
import { SENDERS_CLIENT_REMOTE, type SendersRemote, sendersRemoteOf } from "./remote"
import { type SendersFace, SendersSection } from "./SendersSection"

export const NAMESPACE = "connector-default"

export const SENDER_SECTION_KEYS = [GMAIL_CONNECTOR, PROTON_CONNECTOR] as const

export const inject = ["slots", "locale", "remote", "connection"]

const STYLE =
  ".dshd-senders-add { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }\n.dshd-senders-add > .dshc-ui-field { flex: 1 1 200px; width: auto; }"

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NAMESPACE, { en, ja }), "connector-default: dictionaries")
  ctx.effect(() => {
    const tag = document.createElement("style")
    tag.dataset.plugin = NAMESPACE
    tag.textContent = STYLE
    document.head.append(tag)
    return () => tag.remove()
  }, "connector-default: stylesheet")
  const mounted = ctx.remote.$mount(SENDERS_CLIENT_REMOTE)
  ctx.effect(() => () => mounted.then((unmount) => unmount()), "connector-default: Remote")
  const remote: Promise<SendersRemote> = mounted.then(() => sendersRemoteOf(ctx))
  const face: SendersFace = {
    senders: createSendersClient({ remote, generation: ctx.connection.generation }),
    t: ctx.locale.bind(NAMESPACE),
  }
  for (const key of SENDER_SECTION_KEYS) {
    ctx.effect(
      () =>
        ctx.slots.inject(ENTRY_SECTION_SLOT, () =>
          ctx.slots.register(
            { name: ENTRY_SECTION_SLOT, key, locale: NAMESPACE, inject: (): SendersFace => face },
            SendersSection,
          ),
        ),
      `connector-default: sender policy of ${key}`,
    )
  }
}
