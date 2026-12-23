import type { ConnectorJson, ConnectorText, Disposer } from "./json"

export const INQUIRY_ID = /^[a-z][a-z0-9_-]{0,63}$/
export const INQUIRY_CHOICE_ID = /^[a-z][a-z0-9-]{0,31}$/
export const MAX_INQUIRY_CHOICES = 5

export interface InquiryChoice {
  readonly id: string
  readonly label: ConnectorText
  readonly tone: "neutral" | "allow" | "deny"
}

export interface InquiryContext {
  readonly entryId?: string
  readonly connectionId?: string
}

export interface InquiryRequest {
  readonly owner: string
  readonly key: string
  readonly title: ConnectorText
  readonly body: string
  readonly choices: readonly InquiryChoice[]
  readonly ttlMs: number
  readonly context: InquiryContext
  readonly data: ConnectorJson
}

export interface InquiryOrigin {
  readonly surface: string
  readonly who?: string
}

export interface InquiryAnswer {
  readonly choice: string
  readonly at: number
  readonly origin: InquiryOrigin
}

export type InquiryState =
  | { readonly state: "open" }
  | { readonly state: "answered"; readonly answer: InquiryAnswer }
  | { readonly state: "expired"; readonly at: number }
  | { readonly state: "withdrawn"; readonly at: number }

export interface Inquiry {
  readonly id: string
  readonly owner: string
  readonly key: string
  readonly title: ConnectorText
  readonly body: string
  readonly choices: readonly InquiryChoice[]
  readonly context: InquiryContext
  readonly data: ConnectorJson
  readonly createdAt: number
  readonly updatedAt: number
  readonly expiresAt: number
  readonly status: InquiryState
}

export type InquiryAnswerResult =
  | { readonly ok: true; readonly inquiry: Inquiry }
  | { readonly ok: false; readonly reason: "not-found" | "closed" | "unknown-choice" | "no-owner" }

export interface InquiryOwner {
  readonly id: string
  answered(inquiry: Inquiry, answer: InquiryAnswer): Promise<void>
  expired?(inquiry: Inquiry): Promise<void>
}

export interface InquiryOwnerHandle {
  open(request: Omit<InquiryRequest, "owner">): Promise<Inquiry>
  update(
    key: string,
    change: { readonly body: string; readonly data: ConnectorJson },
  ): Promise<Inquiry>
  withdraw(key: string): Promise<void>
  list(): readonly Inquiry[]
  dispose: Disposer
}

export interface ConnectorInquiries {
  registerOwner(owner: InquiryOwner): InquiryOwnerHandle
  open(): readonly Inquiry[]
  get(inquiryId: string): Inquiry | undefined
  answer(inquiryId: string, choice: string, origin: InquiryOrigin): Promise<InquiryAnswerResult>
  subscribe(listener: () => void): Disposer
}
