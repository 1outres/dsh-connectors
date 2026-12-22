import type { Observable, RemoteResult, StreamHandle } from "@loutres/dsh-connectors/client"
import type { ComponentType } from "react"

export type { Observable, RemoteResult, StreamHandle }

export interface RemoteCodec {
  readonly mode: "strict"
  readonly typeSymbol: string
  create(): { parse(value: unknown): unknown }
}

export interface RemoteInvocationDescriptor {
  readonly id: string
  readonly service: string
  readonly namespace: string
  readonly method: string
  readonly mode?: "stream"
  readonly invocation: { readonly kind: "direct" }
  readonly parameters: readonly {
    readonly name: string
    readonly wire: string
    readonly source: "json"
    readonly codec: RemoteCodec
  }[]
  readonly cancellation?: { readonly parameter: "signal" }
  readonly result: RemoteCodec
}

export interface RemoteContribution {
  readonly package: string
  readonly descriptors: readonly RemoteInvocationDescriptor[]
}

export type Translate = (key: string, params?: Record<string, unknown>) => string

export interface ClientContext {
  effect(effect: () => (() => unknown) | undefined, label?: string): void
  get(name: string): unknown
  readonly slots: {
    inject(key: string, register: () => () => void): () => void
    // biome-ignore lint/suspicious/noExplicitAny: -
    register(options: Record<string, unknown>, component: ComponentType<any>): () => void
  }
  readonly locale: {
    register(namespace: string, dicts: Record<string, Record<string, string>>): () => void
    bind(namespace: string): Translate
  }
  readonly remote: { $mount(contribution: RemoteContribution): Promise<() => Promise<void>> }
  readonly connection: { readonly generation: Observable<object | undefined> }
}
