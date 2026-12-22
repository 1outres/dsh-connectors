import {
  SENDERS_REMOTE,
  SENDERS_REMOTE_JSON_TYPE,
  SENDERS_REMOTE_METHODS,
  SENDERS_REMOTE_PACKAGE,
  type SendersRemoteApi,
  type SendersRemoteMethod,
  sendersEndpointId,
} from "../mail/shared/remote-contract"
import type { SendersSnapshot } from "../mail/shared/senders"
import type {
  ClientContext,
  RemoteCodec,
  RemoteContribution,
  RemoteInvocationDescriptor,
  RemoteResult,
  StreamHandle,
} from "./dsh"

export interface SendersRemote {
  watch(): StreamHandle<SendersSnapshot>
  setUnknown(
    ...args: Parameters<SendersRemoteApi["setUnknown"]>
  ): Promise<RemoteResult<Awaited<ReturnType<SendersRemoteApi["setUnknown"]>>>>
  putRules(
    ...args: Parameters<SendersRemoteApi["putRules"]>
  ): Promise<RemoteResult<Awaited<ReturnType<SendersRemoteApi["putRules"]>>>>
  removeRule(
    ...args: Parameters<SendersRemoteApi["removeRule"]>
  ): Promise<RemoteResult<Awaited<ReturnType<SendersRemoteApi["removeRule"]>>>>
}

const codec: RemoteCodec = {
  mode: "strict",
  typeSymbol: SENDERS_REMOTE_JSON_TYPE,
  create: () => ({ parse: (value: unknown) => value }),
}

function descriptor({
  method,
  parameters,
  stream,
}: SendersRemoteMethod): RemoteInvocationDescriptor {
  return {
    id: sendersEndpointId(method),
    service: SENDERS_REMOTE,
    namespace: SENDERS_REMOTE,
    method,
    ...(stream ? { mode: "stream" as const } : {}),
    invocation: { kind: "direct" },
    parameters: parameters.map((name) => ({ name, wire: name, source: "json", codec })),
    ...(stream ? { cancellation: { parameter: "signal" as const } } : {}),
    result: codec,
  }
}

export const SENDERS_CLIENT_REMOTE: RemoteContribution = {
  package: SENDERS_REMOTE_PACKAGE,
  descriptors: SENDERS_REMOTE_METHODS.map(descriptor),
}

export function sendersRemoteOf(ctx: Pick<ClientContext, "get">): SendersRemote {
  const face = ctx.get(`remote.${SENDERS_REMOTE}`)
  if (face === undefined) throw new Error(`remote.${SENDERS_REMOTE} is not mounted`)
  return face as SendersRemote
}
