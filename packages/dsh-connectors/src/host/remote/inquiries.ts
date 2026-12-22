import type { ConnectorInquiries, Disposer, Inquiry, InquiryOrigin } from "../../contract"
import type { InquiriesSnapshot, InquiryReply, InquiryView } from "../../shared/hub-views"
import { inquiryRefusalText } from "../../shared/inquiries"
import { type RemoteCaller, requireOwner } from "./caller"
import { inquiryChoice, inquiryId, parsed } from "./schemas"

export const WEB_SURFACE: InquiryOrigin = { surface: "web" }

export interface InquiriesHandlers {
  snapshot(caller: RemoteCaller | undefined): () => InquiriesSnapshot
  subscribe(listener: () => void): Disposer
  answer(caller: RemoteCaller | undefined, inquiry: unknown, choice: unknown): Promise<InquiryReply>
}

const ANSWERS = "answers what connectors ask"

function viewOf(inquiry: Inquiry): InquiryView {
  return {
    id: inquiry.id,
    title: inquiry.title,
    body: inquiry.body,
    choices: inquiry.choices,
    context: inquiry.context,
    createdAt: inquiry.createdAt,
    expiresAt: inquiry.expiresAt,
  }
}

export function createInquiriesHandlers(
  inquiries: Pick<ConnectorInquiries, "open" | "answer" | "subscribe">,
): InquiriesHandlers {
  return {
    snapshot(caller) {
      requireOwner(caller, ANSWERS)
      return () => ({ inquiries: inquiries.open().map(viewOf) })
    },
    subscribe: (listener) => inquiries.subscribe(listener),
    async answer(caller, rawInquiry, rawChoice) {
      requireOwner(caller, ANSWERS)
      const id = parsed(inquiryId, rawInquiry, "the question")
      const choice = parsed(inquiryChoice, rawChoice, "the answer")
      const result = await inquiries.answer(id, choice, WEB_SURFACE)
      return result.ok ? { ok: true } : { ok: false, problem: inquiryRefusalText(result.reason) }
    },
  }
}
