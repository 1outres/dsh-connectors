import type { Inquiry } from "../../contract"
import type { WriteQueue } from "../queue"
import type { ConnectorTable } from "../repository"

export interface InquiryStoreDeps {
  readonly inquiries: ConnectorTable<Inquiry>
  readonly queue: WriteQueue
}

export interface InquiryStore {
  get(inquiryId: string): Inquiry | undefined
  list(): readonly Inquiry[]
  put(inquiry: Inquiry): Promise<void>
  delete(inquiryId: string): Promise<void>
}

export function createInquiryStore(deps: InquiryStoreDeps): InquiryStore {
  const records = new Map<string, Inquiry>()
  for (const [inquiryId, record] of deps.inquiries.entries()) {
    records.set(inquiryId, record)
  }
  return {
    get: (inquiryId) => records.get(inquiryId),
    list: () => [...records.values()],
    async put(inquiry) {
      await deps.queue.run(() => deps.inquiries.put(inquiry.id, inquiry))
      records.set(inquiry.id, inquiry)
    },
    async delete(inquiryId) {
      await deps.queue.run(() => deps.inquiries.delete(inquiryId))
      records.delete(inquiryId)
    },
  }
}
