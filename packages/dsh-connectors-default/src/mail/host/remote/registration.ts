import type {
  InvocationDescriptor,
  TypertCodec,
  TypertDisposer,
} from "@deepseek-ai/dsh-typert-protocol"
import {
  SENDERS_REMOTE,
  SENDERS_REMOTE_JSON_TYPE,
  SENDERS_REMOTE_METHODS,
  SENDERS_REMOTE_PACKAGE,
  type SendersRemoteMethod,
  sendersEndpointId,
} from "../../shared/remote-contract"

export interface SendersRemoteContribution {
  readonly package: string
  readonly face: "host"
  readonly schemas: readonly []
  readonly model: { readonly services: []; readonly events: []; readonly objects: [] }
  readonly invocations: readonly InvocationDescriptor[]
}

export interface TypertRegistry {
  register(contribution: SendersRemoteContribution): TypertDisposer
}

const codec: TypertCodec = {
  mode: "strict",
  typeSymbol: SENDERS_REMOTE_JSON_TYPE,
  create: () => ({ parse: (value: unknown) => value }),
}

function invocation({ method, parameters, stream }: SendersRemoteMethod): InvocationDescriptor {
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

export const SENDERS_REMOTE_CONTRIBUTION: SendersRemoteContribution = {
  package: SENDERS_REMOTE_PACKAGE,
  face: "host",
  schemas: [],
  model: { services: [], events: [], objects: [] },
  invocations: SENDERS_REMOTE_METHODS.map(invocation),
}

export const registerSendersRemote = (typert: TypertRegistry): TypertDisposer =>
  typert.register(SENDERS_REMOTE_CONTRIBUTION)

export async function* watchStream<T>(
  read: () => T,
  subscribe: (listener: () => void) => () => void,
  signal?: AbortSignal,
): AsyncIterable<T> {
  let dirty = true
  let wake: (() => void) | undefined
  const unsubscribe = subscribe(() => {
    dirty = true
    wake?.()
  })
  const onAbort = () => wake?.()
  signal?.addEventListener("abort", onAbort)
  try {
    while (signal?.aborted !== true) {
      if (dirty) {
        dirty = false
        yield read()
        continue
      }
      await new Promise<void>((resolve) => {
        wake = resolve
      })
      wake = undefined
    }
  } finally {
    unsubscribe()
    signal?.removeEventListener("abort", onAbort)
  }
}
