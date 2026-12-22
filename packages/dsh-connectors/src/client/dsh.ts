import type { ComponentType, ReactNode } from "react"
import type { Observable } from "./observable"

export type RemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false
      readonly error: {
        readonly code?: string
        readonly message?: string
        readonly details?: unknown
      }
    }

export interface StreamHandle<T> extends AsyncIterable<T> {
  dispose(): void
}

export interface RemoteCodec {
  readonly mode: "strict"
  readonly typeSymbol: string
  create(): { parse(value: unknown): unknown }
}

export interface RemoteParameterDescriptor {
  readonly name: string
  readonly wire: string
  readonly source: "json"
  readonly codec: RemoteCodec
}

export interface RemoteInvocationDescriptor {
  readonly id: string
  readonly service: string
  readonly namespace: string
  readonly method: string
  readonly mode?: "stream"
  readonly invocation: { readonly kind: "direct" }
  readonly parameters: readonly RemoteParameterDescriptor[]
  readonly cancellation?: { readonly parameter: "signal" }
  readonly result: RemoteCodec
}

export interface RemoteContribution {
  readonly package: string
  readonly descriptors: readonly RemoteInvocationDescriptor[]
}

export interface RemoteService {
  $mount(contribution: RemoteContribution): Promise<() => Promise<void>>
}

export type LocalizedText =
  string | { readonly en: string; readonly [locale: string]: string | undefined }

export type Translate = (key: string, params?: Record<string, unknown>) => string

export interface SlotsService {
  inject(key: string, register: () => () => void): () => void
  // biome-ignore lint/suspicious/noExplicitAny: -
  register(options: Record<string, unknown>, component: ComponentType<any>): () => void
}

export type RenderSlot = (
  key: string,
  owner: object,
  options: { readonly entryKey: string; readonly fallback: ReactNode },
) => ReactNode

export interface LocaleService {
  register(namespace: string, dicts: Record<string, Record<string, string>>): () => void
  bind(namespace: string): Translate
  resolveText(text: LocalizedText): string
  getSnapshot(): { readonly active: string }
  subscribe?(listener: () => void): () => void
}

export interface ClientContext {
  effect(effect: () => (() => unknown) | undefined, label?: string): void
  get(name: string): unknown
  readonly slots: SlotsService
  readonly locale: LocaleService
  readonly remote: RemoteService
  readonly connection: { readonly generation: Observable<object | undefined> }
}

export interface SettingsSectionOwnerProps {
  close(): void
}

export const SLOT = {
  settingsSection: "settings.section",
  settingsSectionIcon: "settings.section.icon",
  shellOverlay: "shell.overlay",
  approvalDetail: "conversation.approval.detail",
} as const

export interface ChatToolHead {
  readonly callId: string
  readonly name: string
  readonly subCalls: readonly ChatToolBlock[]
}

export type ChatToolBlock =
  | (ChatToolHead & { readonly phase: "preparing" })
  | (ChatToolHead & { readonly phase: "start"; readonly argsRaw: string })
  | (ChatToolHead & { readonly kind: "tool-result" })

export interface ChatNodeView {
  readonly kind: string
  readonly data: unknown
}

export interface ChatSnapshotView {
  readonly nodes: { values(): readonly ChatNodeView[] }
}

export type Select<S> = <T>(selector: (value: S) => T) => T

export interface ApprovalDetailRuntime {
  readonly callId: string
  readonly useChat: Select<ChatSnapshotView>
}
