import type { ConnectionAttemptDetail, ConnectionsSnapshot } from "../contract"
import type {
  AsksSnapshot,
  HubOverview,
  HubPage,
  InquiriesSnapshot,
  PageSubject,
} from "../shared/hub-views"
import type { McpEntryWatch } from "../shared/mcp-views"
import {
  type HubAccountsApi,
  type HubAsksApi,
  type HubEntriesApi,
  type HubInquiriesApi,
  type HubMcpApi,
  REMOTE_ENDPOINTS,
  REMOTE_JSON_TYPE,
  REMOTE_PACKAGE,
  type RemoteEndpoint,
  type RemoteNamespace,
} from "../shared/remote-contract"
import type {
  ClientContext,
  RemoteCodec,
  RemoteContribution,
  RemoteInvocationDescriptor,
  RemoteResult,
  StreamHandle,
} from "./dsh"

export type Remoted<Api> = {
  readonly [Method in keyof Api]: Api[Method] extends (...args: infer Args) => infer Result
    ? (...args: Args) => Promise<RemoteResult<Awaited<Result>>>
    : never
}

export interface EntriesRemote extends Remoted<Omit<HubEntriesApi, "watchOverview" | "watchPage">> {
  watchOverview(cursor: string | undefined): StreamHandle<HubOverview>
  watchPage(subject: PageSubject, cursor: string | undefined): StreamHandle<HubPage>
}

export interface AccountsRemote extends Remoted<Omit<HubAccountsApi, "watch" | "watchAttempt">> {
  watch(): StreamHandle<ConnectionsSnapshot>
  watchAttempt(attemptId: string): StreamHandle<ConnectionAttemptDetail>
}

export interface AsksRemote extends Remoted<Omit<HubAsksApi, "watch">> {
  watch(): StreamHandle<AsksSnapshot>
}

export interface McpRemote extends Remoted<Omit<HubMcpApi, "watch">> {
  watch(entryId: string): StreamHandle<McpEntryWatch>
}

export interface InquiriesRemote extends Remoted<Omit<HubInquiriesApi, "watch">> {
  watch(): StreamHandle<InquiriesSnapshot>
}

export interface HubRemote {
  readonly connectorHubEntries: EntriesRemote
  readonly connectorHubAccounts: AccountsRemote
  readonly connectorHubAsks: AsksRemote
  readonly connectorHubMcp: McpRemote
  readonly connectorHubInquiries: InquiriesRemote
}

const codec: RemoteCodec = {
  mode: "strict",
  typeSymbol: REMOTE_JSON_TYPE,
  create: () => ({ parse: (value: unknown) => value }),
}

function descriptor({
  id,
  namespace,
  method,
  contract,
}: RemoteEndpoint): RemoteInvocationDescriptor {
  return {
    id,
    service: namespace,
    namespace,
    method,
    ...(contract.stream ? { mode: "stream" as const } : {}),
    invocation: { kind: "direct" },
    parameters: contract.parameters.map(({ name, optional }) => ({
      name,
      wire: name,
      source: "json",
      codec,
      ...(optional ? { acceptsUndefined: true as const } : {}),
    })),
    ...(contract.stream ? { cancellation: { parameter: "signal" as const } } : {}),
    result: codec,
  }
}

export const HUB_REMOTE: RemoteContribution = {
  package: REMOTE_PACKAGE,
  descriptors: REMOTE_ENDPOINTS.map(descriptor),
}

export function remoteFaceOf<Namespace extends RemoteNamespace>(
  ctx: Pick<ClientContext, "get">,
  namespace: Namespace,
): HubRemote[Namespace] {
  const face = ctx.get(`remote.${namespace}`)
  if (face === undefined) throw new Error(`remote.${namespace} is not mounted`)
  return face as HubRemote[Namespace]
}

export async function settledValue<T>(pending: Promise<RemoteResult<T>>): Promise<T> {
  const result = await pending
  if (result.ok) return result.value
  throw new Error(result.error.message ?? "the request was refused")
}
