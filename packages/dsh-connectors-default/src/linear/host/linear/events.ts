import type {
  ConnectorEvent,
  ConnectorEventKind,
  ConnectorEventSource,
  ConnectorJson,
} from "@loutres/dsh-connectors/contract"
import { oneLine } from "../../../mail/library"
import type { LinearAccess } from "../access"
import type { LinearNotification } from "./answers"

const INITIAL_LIMIT = 50
const PAGE_LIMIT = 100
const MAX_PAGES = 5

interface EventCursor {
  readonly createdAt: string | null
  readonly ids: readonly string[]
}

const KINDS: readonly ConnectorEventKind[] = [
  {
    kind: "linear.issue.assigned",
    label: { en: "Issue assigned to you", ja: "課題の担当に選ばれた" },
  },
  {
    kind: "linear.issue.unassigned",
    label: { en: "Issue unassigned from you", ja: "課題の担当から外れた" },
  },
  {
    kind: "linear.issue.mentioned",
    label: { en: "You were mentioned", ja: "メンションされた" },
  },
  {
    kind: "linear.issue.commented",
    label: {
      en: "New comment on a followed issue",
      ja: "購読している課題にコメントが付いた",
    },
  },
  {
    kind: "linear.issue.status_changed",
    label: { en: "Issue status changed", ja: "課題の状態が変わった" },
  },
  {
    kind: "linear.issue.reaction",
    label: {
      en: "Reaction to your comment or emoji",
      ja: "コメントや絵文字にリアクションが付いた",
    },
  },
  {
    kind: "linear.notification.other",
    label: { en: "Other notification", ja: "その他の通知" },
  },
]

const KIND_BY_TYPE: Readonly<Record<string, string>> = {
  issueAssignedToYou: "linear.issue.assigned",
  issueUnassignedFromYou: "linear.issue.unassigned",
  issueMention: "linear.issue.mentioned",
  issueCommentMention: "linear.issue.mentioned",
  issueNewComment: "linear.issue.commented",
  issueStatusChanged: "linear.issue.status_changed",
  issueCommentReaction: "linear.issue.reaction",
  issueEmojiReaction: "linear.issue.reaction",
}

function kindOf(type: string): string {
  return KIND_BY_TYPE[type] ?? "linear.notification.other"
}

function cursorOf(value: ConnectorJson | undefined): EventCursor | undefined {
  if (value === undefined || value === null || typeof value !== "object") {
    return undefined
  }
  if (Array.isArray(value as unknown)) return undefined
  const object = value as { readonly createdAt?: ConnectorJson; readonly ids?: ConnectorJson }
  const createdAt = object.createdAt
  const ids = object.ids
  if (createdAt !== null && typeof createdAt !== "string") return undefined
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) {
    return undefined
  }
  return { createdAt, ids: ids as string[] }
}

function latestCursor(notifications: readonly LinearNotification[]): EventCursor | undefined {
  let createdAt: string | undefined
  for (const notification of notifications) {
    if (createdAt === undefined || notification.createdAt > createdAt) {
      createdAt = notification.createdAt
    }
  }
  if (createdAt === undefined) return undefined
  const ids = [
    ...new Set(
      notifications
        .filter((notification) => notification.createdAt === createdAt)
        .map((notification) => notification.id),
    ),
  ]
  return { createdAt, ids }
}

function excerpt(text: string): string {
  const line = oneLine(text)
  return line.length > 80 ? `${line.slice(0, 80)}…` : line
}

function summaryOf(notification: LinearNotification): string {
  const actor = notification.actor === null ? "" : ` by ${oneLine(notification.actor.name)}`
  if (notification.issue === null) {
    return oneLine(`${notification.type}${actor}`)
  }
  const issue = `${notification.issue.identifier} ${oneLine(notification.issue.title)}`
  const comment = notification.comment === null ? "" : `: ${excerpt(notification.comment.body)}`
  switch (notification.type) {
    case "issueAssignedToYou":
      return oneLine(`Assigned to you: ${issue}${actor}`)
    case "issueUnassignedFromYou":
      return oneLine(`Unassigned from you: ${issue}${actor}`)
    case "issueMention":
      return oneLine(`Mentioned: ${issue}${actor}`)
    case "issueCommentMention":
      return oneLine(`Mentioned in a comment on ${issue}${actor}${comment}`)
    case "issueNewComment":
      return oneLine(`New comment on ${issue}${actor}${comment}`)
    case "issueStatusChanged":
      return oneLine(`Status changed: ${issue}${actor}`)
    case "issueCommentReaction":
    case "issueEmojiReaction":
      return oneLine(`Reaction on ${issue}${actor}${comment}`)
    default:
      return oneLine(`${notification.type}: ${issue}${actor}`)
  }
}

function eventOf(notification: LinearNotification, subject: string): ConnectorEvent {
  const event: ConnectorEvent = {
    key: `linear:notification:${notification.id}`,
    kind: kindOf(notification.type),
    occurredAt: Date.parse(notification.createdAt),
    summary: summaryOf(notification),
    ref: {
      notification_id: notification.id,
      type: notification.type,
      issue_id: notification.issue?.id ?? null,
      issue_identifier: notification.issue?.identifier ?? null,
      comment_id: notification.comment?.id ?? null,
      url: notification.issue?.url ?? notification.comment?.url ?? null,
    },
  }
  return notification.actor !== null && notification.actor.id === subject
    ? { ...event, own: true }
    : event
}

export function linearEvents(): ConnectorEventSource<LinearAccess> {
  return {
    kinds: KINDS,
    urgency: "batched",
    intervalMs: 120_000,
    async poll(source, value) {
      const client = source.connection.access.client
      const subject = source.connection.info.account.subject
      const cursor = cursorOf(value)
      if (cursor === undefined) {
        const page = await client.notifications({ first: INITIAL_LIMIT }, source.signal)
        const latest = latestCursor(page.nodes)
        return {
          events: [],
          cursor:
            latest === undefined
              ? { createdAt: null, ids: [] }
              : { createdAt: latest.createdAt, ids: [...latest.ids] },
        }
      }
      const notifications: LinearNotification[] = []
      let after: string | undefined
      let truncated = false
      let gap: string | undefined
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const result = await client.notifications(
          {
            first: PAGE_LIMIT,
            ...(cursor.createdAt === null ? {} : { createdAt: cursor.createdAt }),
            ...(after === undefined ? {} : { after }),
          },
          source.signal,
        )
        notifications.push(...result.nodes)
        if (!result.pageInfo.hasNextPage) break
        if (page === MAX_PAGES - 1) {
          truncated = true
          break
        }
        if (result.pageInfo.endCursor === null) {
          gap = "Linear said there are more notifications but gave no cursor"
          break
        }
        after = result.pageInfo.endCursor
      }
      const seen = new Set<string>()
      const unique = notifications.filter((notification) => {
        if (seen.has(notification.id)) return false
        seen.add(notification.id)
        return true
      })
      const boundary = new Set(cursor.createdAt === null ? [] : cursor.ids)
      const fresh = unique.filter(
        (notification) =>
          !(
            cursor.createdAt !== null &&
            notification.createdAt === cursor.createdAt &&
            boundary.has(notification.id)
          ),
      )
      const events = fresh
        .map((notification) => eventOf(notification, subject))
        .sort(
          (left, right) => left.occurredAt - right.occurredAt || left.key.localeCompare(right.key),
        )
      const latest = latestCursor(unique)
      const next: EventCursor = latest ?? cursor
      return {
        events,
        cursor: { createdAt: next.createdAt, ids: [...next.ids] },
        ...(truncated
          ? { gap: "too many new notifications; older ones were skipped" }
          : gap === undefined
            ? {}
            : { gap }),
      }
    },
  }
}
