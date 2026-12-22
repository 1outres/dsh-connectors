import type { EventRecord, Inquiry } from "../../contract"
import {
  type EventStreamRecord,
  eventRecordSchema,
  eventStreamRecordSchema,
} from "../events/domain"
import { inquiryRecordSchema } from "../inquiries/domain"
import type { ConnectorTable } from "../repository"

export const CONNECTOR_FEED_DOMAIN = {
  name: "dsh_connector_feed",
  version: 1,
  tables: {
    streams: { valueSchema: eventStreamRecordSchema },
    records: { valueSchema: eventRecordSchema },
    inquiries: { valueSchema: inquiryRecordSchema },
  },
} as const

export interface ConnectorFeedTables {
  readonly streams: ConnectorTable<EventStreamRecord>
  readonly records: ConnectorTable<EventRecord>
  readonly inquiries: ConnectorTable<Inquiry>
}
