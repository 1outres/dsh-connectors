import type { ConnectionView, ConnectorText, InquiryChoice } from "../../contract"
import type { HubPage, InquiryView } from "../../shared/hub-views"
import { entryName } from "../models/rows"

export function inquiriesForPage(
  inquiries: readonly InquiryView[],
  page: Pick<HubPage, "subject" | "entries">,
): readonly InquiryView[] {
  if (page.subject.kind === "global") return inquiries
  const entryIds = new Set(page.entries.map((entry) => entry.id))
  const accounts = new Set(page.entries.flatMap((entry) => entry.values.accounts))
  return inquiries.filter(({ context }) => {
    if (context.entryId !== undefined) return entryIds.has(context.entryId)
    if (context.connectionId !== undefined) return accounts.has(context.connectionId)
    return true
  })
}

export interface InquiryWhere {
  readonly connector?: ConnectorText
  readonly account?: string
}

export function inquiryWhere(
  inquiry: InquiryView,
  page: Pick<HubPage, "entries">,
  connections: readonly ConnectionView[],
): InquiryWhere {
  const entry = page.entries.find((candidate) => candidate.id === inquiry.context.entryId)
  const connection = connections.find((candidate) => candidate.id === inquiry.context.connectionId)
  return {
    ...(entry === undefined ? {} : { connector: entryName(entry) }),
    ...(connection === undefined ? {} : { account: connection.label }),
  }
}

export type ChoiceLook = { readonly variant: "primary" | "secondary"; readonly tone?: "danger" }

export function choiceLook(choice: InquiryChoice): ChoiceLook {
  switch (choice.tone) {
    case "allow":
      return { variant: "primary" }
    case "deny":
      return { variant: "secondary", tone: "danger" }
    case "neutral":
      return { variant: "secondary" }
  }
}

const DAY_MS = 24 * 60 * 60_000

export function daysLeft(expiresAt: number, now: number): number {
  return Math.max(0, Math.ceil((expiresAt - now) / DAY_MS))
}
