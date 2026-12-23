import type { ConnectionInfo, InquiryOrigin } from "@loutres/dsh-connectors/contract"
import type {
  SenderInquiryView,
  SenderPolicyView,
  SenderRuleChange,
  SendersSnapshot,
} from "../../shared/senders"
import type { SenderLibrary } from "./library"

export interface SenderApi {
  snapshot(): SendersSnapshot
  view(connectionId: string): SenderPolicyView
  importPolicy(connectionId: string, policy: unknown): Promise<void>
  setUnknown(connectionId: string, unknown: unknown): Promise<SenderPolicyView>
  putRules(
    connectionId: string,
    rules: readonly SenderRuleChange[],
    origin: InquiryOrigin,
  ): Promise<SenderPolicyView>
  removeRule(connectionId: string, match: unknown): Promise<SenderPolicyView>
  copy(fromConnectionId: string, toConnectionId: string): Promise<SenderPolicyView>
  inquiries(connectionId: string): readonly SenderInquiryView[]
}

export interface SenderApiDeps {
  readonly library: SenderLibrary
  connections(): readonly ConnectionInfo[]
}

function accountName(info: ConnectionInfo): string {
  const email = info.account.email
  return email === undefined || email === info.label ? info.label : `${info.label} <${email}>`
}

export function createSenderApi(deps: SenderApiDeps): SenderApi {
  const requireConnection = (connectionId: string): ConnectionInfo => {
    const info = deps.connections().find((connection) => connection.id === connectionId)
    if (info === undefined) throw new Error(`no account "${connectionId}"`)
    return info
  }
  const inquiriesOf = (connectionId: string): readonly SenderInquiryView[] =>
    deps.library
      .holds()
      .filter((record) => record.connectionId === connectionId)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(deps.library.view)
  const view = (connectionId: string): SenderPolicyView => {
    const policy = deps.library.policy(connectionId)
    return {
      connectionId,
      account: accountName(requireConnection(connectionId)),
      ...(policy === undefined ? {} : { policy }),
      inquiries: inquiriesOf(connectionId),
    }
  }
  return {
    snapshot: () => ({
      accounts: deps
        .connections()
        .filter((info) => info.services.length > 0)
        .map((info) => view(info.id)),
    }),
    view,
    async importPolicy(connectionId, policy) {
      await deps.library.importPolicy(connectionId, policy)
    },
    async setUnknown(connectionId, unknown) {
      requireConnection(connectionId)
      await deps.library.setUnknown(connectionId, unknown)
      return view(connectionId)
    },
    async putRules(connectionId, rules, origin) {
      requireConnection(connectionId)
      await deps.library.putRules(connectionId, rules, origin)
      return view(connectionId)
    },
    async removeRule(connectionId, match) {
      requireConnection(connectionId)
      await deps.library.removeRule(connectionId, match)
      return view(connectionId)
    },
    async copy(fromConnectionId, toConnectionId) {
      requireConnection(fromConnectionId)
      requireConnection(toConnectionId)
      await deps.library.copy(fromConnectionId, toConnectionId)
      return view(toConnectionId)
    },
    inquiries: inquiriesOf,
  }
}
