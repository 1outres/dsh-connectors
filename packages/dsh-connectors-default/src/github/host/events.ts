import type {
  ConnectorEvent,
  ConnectorEventKind,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorPoll,
} from "@loutres/dsh-connectors/contract"
import { z } from "zod"
import { oneLine } from "../../mail/library"
import type { GitHubAccess } from "./access"
import type { GitHubNotification } from "./github/answers"
import type { OwnChanges, OwnThread } from "./model/own"

export const DEFAULT_POLL_INTERVAL_SECONDS = 60
export const EVENT_INTERVAL_MS = 60_000
const MAX_PAGES = 4
const MAX_EVENTS = 200

interface KindInfo {
  readonly reason: string
  readonly kind: string
  readonly label: { readonly en: string; readonly ja: string }
}

const KIND_INFOS: readonly KindInfo[] = [
  {
    reason: "mention",
    kind: "github.notification.mention",
    label: { en: "Mention", ja: "メンション" },
  },
  {
    reason: "team_mention",
    kind: "github.notification.team_mention",
    label: { en: "Team mention", ja: "チームのメンション" },
  },
  {
    reason: "review_requested",
    kind: "github.notification.review_requested",
    label: { en: "Review requested", ja: "レビュー依頼" },
  },
  {
    reason: "assign",
    kind: "github.notification.assign",
    label: { en: "Assigned", ja: "担当者に追加" },
  },
  {
    reason: "comment",
    kind: "github.notification.comment",
    label: { en: "Comment", ja: "コメント" },
  },
  {
    reason: "author",
    kind: "github.notification.author",
    label: { en: "Thread you created", ja: "作成したスレッドの更新" },
  },
  {
    reason: "manual",
    kind: "github.notification.manual",
    label: { en: "Subscribed thread", ja: "購読したスレッドの更新" },
  },
  {
    reason: "subscribed",
    kind: "github.notification.subscribed",
    label: { en: "Watched repository", ja: "購読したリポジトリの更新" },
  },
  {
    reason: "state_change",
    kind: "github.notification.state_change",
    label: { en: "State changed", ja: "スレッドの状態の変更" },
  },
  {
    reason: "ci_activity",
    kind: "github.notification.ci_activity",
    label: { en: "CI completed", ja: "CI の完了" },
  },
  {
    reason: "security_alert",
    kind: "github.notification.security_alert",
    label: { en: "Security alert", ja: "セキュリティ警告" },
  },
  {
    reason: "security_advisory_credit",
    kind: "github.notification.security_advisory_credit",
    label: { en: "Security advisory credit", ja: "セキュリティアドバイザリの功績" },
  },
  {
    reason: "invitation",
    kind: "github.notification.invitation",
    label: { en: "Invitation", ja: "招待" },
  },
  {
    reason: "approval_requested",
    kind: "github.notification.approval_requested",
    label: { en: "Approval requested", ja: "デプロイの承認依頼" },
  },
  {
    reason: "agent_session_finished",
    kind: "github.notification.agent_session_finished",
    label: { en: "Agent session finished", ja: "エージェントのセッションの完了" },
  },
  {
    reason: "member_feature_requested",
    kind: "github.notification.member_feature_requested",
    label: { en: "Member feature requested", ja: "機能の有効化の依頼" },
  },
]

const OTHER_KIND = "github.notification.other"

const CursorSchema = z
  .object({
    lastModified: z.string(),
    etag: z.string(),
    pollAfter: z.number().int().nonnegative(),
    skip: z.array(z.string()).optional(),
  })
  .strip()

type Cursor = z.infer<typeof CursorSchema>

function cursorOf(value: ConnectorJson | undefined): Cursor | undefined {
  if (value === undefined || value === null) return undefined
  const parsed = CursorSchema.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

function kindOf(reason: string): string {
  return KIND_INFOS.find((info) => info.reason === reason)?.kind ?? OTHER_KIND
}

function intervalOf(headers: Readonly<Record<string, string>>): number {
  const value = headers["x-poll-interval"]
  if (value === undefined || !/^\d+$/.test(value.trim())) return DEFAULT_POLL_INTERVAL_SECONDS
  const seconds = Number(value.trim())
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : DEFAULT_POLL_INTERVAL_SECONDS
}

function numberFromUrl(url: string | undefined, pattern: RegExp): string | undefined {
  if (url === undefined) return undefined
  const match = pattern.exec(url)
  return match === null ? undefined : match[1]
}

function subjectText(notification: GitHubNotification): string {
  const type = notification.subject.type
  const number = numberFromUrl(
    notification.subject.url ?? undefined,
    /\/(?:issues|pulls|discussions)\/(\d+)$/,
  )
  if (type === "Issue") return number === undefined ? "issue" : `issue #${number}`
  if (type === "PullRequest")
    return number === undefined ? "pull request" : `pull request #${number}`
  if (type === "Discussion") return number === undefined ? "discussion" : `discussion #${number}`
  if (type === "Commit") {
    const sha = numberFromUrl(notification.subject.url ?? undefined, /\/commits\/([0-9a-f]+)$/)
    return sha === undefined ? "commit" : `commit ${sha.slice(0, 7)}`
  }
  if (type === "Release") return "release"
  if (type === "CheckSuite") return "check suite"
  return type
}

function subjectNumber(
  notification: GitHubNotification,
): { readonly kind: string; readonly id: string } | undefined {
  const url = notification.subject.url ?? undefined
  const issue = numberFromUrl(url, /\/(?:issues|pulls|discussions)\/(\d+)$/)
  if (issue !== undefined) return { kind: "thread", id: issue }
  const commit = numberFromUrl(url, /\/commits\/([0-9a-f]+)$/)
  if (commit !== undefined) return { kind: "commit", id: commit }
  const release = numberFromUrl(url, /\/releases\/(\d+)$/)
  if (release !== undefined) return { kind: "release", id: release }
  return undefined
}

function ownThreadOf(notification: GitHubNotification): OwnThread | undefined {
  const subject = subjectNumber(notification)
  if (subject === undefined) return undefined
  return {
    repository: notification.repository.full_name,
    kind: subject.kind as OwnThread["kind"],
    id: subject.id,
  }
}

function eventOf(
  notification: GitHubNotification,
  connectionId: string,
  ownChanges: OwnChanges,
): ConnectorEvent {
  const occurredAt = Date.parse(notification.updated_at)
  if (!Number.isSafeInteger(occurredAt) || occurredAt < 0) {
    throw new Error("GitHub returned a notification without a usable updated_at")
  }
  const thread = ownThreadOf(notification)
  const own =
    thread === undefined ? false : ownChanges.isOwn(connectionId, thread, notification.updated_at)
  const number = numberFromUrl(
    notification.subject.url ?? undefined,
    /\/(?:issues|pulls|discussions)\/(\d+)$/,
  )
  return {
    key: `${notification.id}:${notification.updated_at}`,
    kind: kindOf(notification.reason),
    occurredAt,
    summary: `${notification.repository.full_name} ${subjectText(notification)}: ${oneLine(notification.subject.title)}`,
    ref: {
      thread_id: notification.id,
      reason: notification.reason,
      unread: notification.unread,
      repository: notification.repository.full_name,
      subject_type: notification.subject.type,
      subject_title: notification.subject.title,
      subject_url: notification.subject.url ?? null,
      ...(number === undefined ? {} : { subject_number: number }),
    },
    ...(own ? { own: true } : {}),
  }
}

export interface GitHubEventsDeps {
  readonly now: () => number
  readonly own: OwnChanges
}

export function githubEvents(deps: GitHubEventsDeps): ConnectorEventSource<GitHubAccess> {
  const kinds: ConnectorEventKind[] = [
    ...KIND_INFOS.map((info) => ({ kind: info.kind, label: info.label })),
    { kind: OTHER_KIND, label: { en: "Other notification", ja: "その他の通知" } },
  ]
  return {
    kinds,
    urgency: "batched",
    intervalMs: EVENT_INTERVAL_MS,
    async poll(source, value): Promise<ConnectorPoll> {
      const cursor = cursorOf(value)
      const access = source.connection.access
      const now = deps.now()
      const signal = source.signal
      if (cursor === undefined) {
        const first = await access.client.notifications(
          { limit: 50, page: 1, all: true },
          undefined,
          signal,
        )
        const lastModified = first.headers["last-modified"]
        const etag = first.headers.etag
        if (lastModified === undefined || etag === undefined) {
          throw new Error("GitHub did not send Last-Modified or ETag for notifications")
        }
        const lastModifiedMs = Date.parse(lastModified)
        const skip = first.items
          .filter((notification) => Date.parse(notification.updated_at) === lastModifiedMs)
          .map((notification) => `${notification.id}:${notification.updated_at}`)
        return {
          events: [],
          cursor: {
            lastModified,
            etag,
            pollAfter: now + intervalOf(first.headers) * 1000,
            ...(skip.length === 0 ? {} : { skip }),
          },
        }
      }
      if (cursor.pollAfter > now) return { events: [], cursor }
      const firstPage = await access.client.notifications(
        { limit: 50, page: 1, all: true },
        { ifModifiedSince: cursor.lastModified, ifNoneMatch: cursor.etag },
        signal,
      )
      const pollAfter = now + intervalOf(firstPage.headers) * 1000
      if (firstPage.notModified) {
        return { events: [], cursor: { ...cursor, pollAfter } }
      }
      const lastModifiedMs = Date.parse(cursor.lastModified)
      const collected: GitHubNotification[] = [...firstPage.items]
      let page = firstPage
      let pageNumber = 1
      while (page.hasNext && pageNumber < MAX_PAGES) {
        const oldest = page.items.at(-1)
        if (oldest === undefined || Date.parse(oldest.updated_at) < lastModifiedMs) break
        pageNumber += 1
        page = await access.client.notifications(
          { limit: 50, page: pageNumber, all: true },
          undefined,
          signal,
        )
        collected.push(...page.items)
      }
      const fresh = collected
        .filter((notification) => Date.parse(notification.updated_at) >= lastModifiedMs)
        .filter(
          (notification) =>
            !(cursor.skip ?? []).includes(`${notification.id}:${notification.updated_at}`),
        )
        .sort((left, right) => Date.parse(left.updated_at) - Date.parse(right.updated_at))
      const more = page.hasNext && pageNumber === MAX_PAGES
      const chosen = fresh.length > MAX_EVENTS ? fresh.slice(fresh.length - MAX_EVENTS) : fresh
      const events = chosen.map((notification) =>
        eventOf(notification, source.connection.info.id, deps.own),
      )
      const lastModified = firstPage.headers["last-modified"]
      const etag = firstPage.headers.etag
      if (lastModified === undefined || etag === undefined) {
        throw new Error("GitHub did not send Last-Modified or ETag for notifications")
      }
      const gap =
        fresh.length > MAX_EVENTS || more
          ? `more than ${MAX_EVENTS} notifications arrived since the last poll; older ones were skipped`
          : undefined
      return {
        events,
        cursor: {
          lastModified,
          etag,
          pollAfter,
          ...(cursor.skip === undefined ? {} : { skip: cursor.skip }),
        },
        ...(gap === undefined ? {} : { gap }),
      }
    },
  }
}
