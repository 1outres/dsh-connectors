import type { EntryView, PageSubject } from "../../shared/hub-views"
import { ENTRY_SECTION_SLOT, TARGET_SECTION_SLOT } from "../slot-contract"

export interface EntrySectionSeat {
  readonly slot: string
  readonly key: string
}

export function entrySections(subject: PageSubject, entry: EntryView): readonly EntrySectionSeat[] {
  const keys = [
    entry.source,
    ...(entry.connector === undefined || entry.connector === entry.source ? [] : [entry.connector]),
  ]
  return [
    ...keys.map((key) => ({ slot: ENTRY_SECTION_SLOT, key })),
    ...(subject.kind === "target" ? [{ slot: TARGET_SECTION_SLOT, key: subject.target.kind }] : []),
  ]
}
