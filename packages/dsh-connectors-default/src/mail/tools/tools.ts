import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import type { MailAccount } from "../access/mailbox"
import type { MailToolsOptions } from "./context"
import { draftTools } from "./draft-tools"
import { organizingTools } from "./organizing-tools"
import { readingTools } from "./reading-tools"
import { imapSender } from "./sender"
import { sendingTools } from "./sending-tools"

export function mailTools<H extends MailAccount>(
  options: MailToolsOptions,
): ConnectorTool<H, undefined>[] {
  const sender = imapSender<H>()
  return [
    ...readingTools<H>(options),
    ...organizingTools<H>(options),
    ...draftTools<H>(options, sender),
    ...sendingTools<H>(options, sender),
  ]
}
