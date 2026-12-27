import type {
  ConnectorEvent,
  ConnectorEventKind,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorPoll,
} from "@loutres/dsh-connectors/contract"
import { json } from "../../mail/library"
import type { MattermostAccess } from "./access"
import type {
  MattermostChannel,
  MattermostPost,
  MattermostTeam,
  MattermostUserThread,
  MattermostUserThreads,
} from "./mattermost/answers"
import type { PostPage } from "./mattermost/client"
import { MattermostError } from "./mattermost/failure"
import { mentionRulesOf, mentionsMe } from "./model/mentions"
import { snippet } from "./model/text"

export const MATTERMOST_MENTION = "mattermost.mention"
export const MATTERMOST_DM = "mattermost.dm"
export const MATTERMOST_THREAD_REPLY = "mattermost.thread_reply"

const EVENT_KINDS: readonly ConnectorEventKind[] = [
  {
    kind: MATTERMOST_MENTION,
    label: { en: "Mention", ja: "メンション" },
  },
  {
    kind: MATTERMOST_DM,
    label: { en: "Direct or group message", ja: "ダイレクトメッセージ・グループメッセージ" },
  },
  {
    kind: MATTERMOST_THREAD_REPLY,
    label: { en: "Thread reply", ja: "スレッドの返信" },
  },
]

const PRIORITY: Readonly<Record<string, number>> = {
  [MATTERMOST_DM]: 3,
  [MATTERMOST_MENTION]: 2,
  [MATTERMOST_THREAD_REPLY]: 1,
}

interface Cursor {
  readonly at: number
  readonly channels: Readonly<Record<string, number>>
  readonly teams: Readonly<Record<string, number>>
}

interface Candidate {
  readonly post: MattermostPost
  readonly kind: string
  readonly channel: MattermostChannel | undefined
  readonly teamName: string | undefined
}

const LIMIT_GAP = "Mattermost had more to read than one poll allows; the rest will come next time."
const THREAD_GAP = "A followed thread could not be read."
const CHANNEL_GAP = "A channel could not be read."
const CHANNEL_LIMIT_GAP =
  "Mattermost returned the maximum of 1000 posts for a channel; the rest will come next time."

const MAX_REQUESTS = 200
const MAX_THREAD_PAGE = 200
const THREAD_LIST_PAGE = 60
const OVERLAP_MS = 1000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function numberMapOf(value: unknown): Readonly<Record<string, number>> | undefined {
  if (!isRecord(value)) return undefined
  const result: Record<string, number> = {}
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "number" || !Number.isFinite(entry)) return undefined
    result[key] = entry
  }
  return result
}

function cursorOf(value: ConnectorJson | undefined): Cursor | undefined {
  if (value === undefined || !isRecord(value)) return undefined
  const at = value.at
  const channels = numberMapOf(value.channels)
  const teams = numberMapOf(value.teams)
  if (
    typeof at !== "number" ||
    !Number.isFinite(at) ||
    channels === undefined ||
    teams === undefined
  ) {
    return undefined
  }
  return { at, channels, teams }
}

function dateOf(headers: Readonly<Record<string, string>>): number {
  const value = headers.date
  if (value === undefined) throw new Error("Mattermost did not send a Date header")
  const parsed = Date.parse(value)
  if (Number.isNaN(parsed)) throw new Error("Mattermost's Date header was not a date")
  return parsed
}

class RequestBudget {
  private used = 0

  constructor(private readonly limit: number) {}

  take(reserve = 0): boolean {
    if (this.used + reserve >= this.limit) return false
    this.used += 1
    return true
  }
}

function priority(kind: string): number {
  return PRIORITY[kind] ?? 0
}

function put(candidates: Map<string, Candidate>, candidate: Candidate): void {
  const existing = candidates.get(candidate.post.id)
  if (existing === undefined) {
    candidates.set(candidate.post.id, candidate)
    return
  }
  const channel = candidate.channel ?? existing.channel
  const teamName = candidate.teamName ?? existing.teamName
  if (priority(candidate.kind) > priority(existing.kind)) {
    candidates.set(candidate.post.id, { ...candidate, channel, teamName })
  } else if (channel !== existing.channel || teamName !== existing.teamName) {
    candidates.set(candidate.post.id, { ...existing, channel, teamName })
  }
}

function teamNameOf(team: MattermostTeam): string {
  return team.display_name === "" ? team.name : team.display_name
}

function channelLabelOf(candidate: Candidate): string {
  const channel = candidate.channel
  const name =
    channel === undefined
      ? candidate.post.channel_id
      : channel.name !== ""
        ? channel.name
        : (channel.display_name ?? "") !== ""
          ? (channel.display_name ?? "")
          : channel.id
  const team = (candidate.teamName ?? "") === "" ? "" : ` (${candidate.teamName ?? ""})`
  return `#${name}${team}`
}

function summaryOf(candidate: Candidate, username: string): string {
  const excerpt = snippet(candidate.post.message ?? "", 160) || "(no text)"
  const where = channelLabelOf(candidate)
  switch (candidate.kind) {
    case MATTERMOST_DM:
      return `${candidate.channel?.type === "G" ? "Group message" : "Direct message"} from @${username}: ${excerpt}`
    case MATTERMOST_MENTION:
      return `Mention in ${where} by @${username}: ${excerpt}`
    case MATTERMOST_THREAD_REPLY:
      return `Reply in thread in ${where} by @${username}: ${excerpt}`
    default:
      return `${where} by @${username}: ${excerpt}`
  }
}

function gone(error: unknown): boolean {
  return (
    error instanceof MattermostError &&
    (error.failure.kind === "not-found" || error.failure.kind === "forbidden")
  )
}

function postKindOf(
  post: MattermostPost,
  channel: MattermostChannel | undefined,
  rules: ReturnType<typeof mentionRulesOf>,
): string | undefined {
  if (channel !== undefined && (channel.type === "D" || channel.type === "G")) {
    return MATTERMOST_DM
  }
  return mentionsMe(post.message ?? "", rules) ? MATTERMOST_MENTION : undefined
}

function isSystemPost(post: MattermostPost): boolean {
  return (post.type ?? "").startsWith("system_")
}

async function initialPoll(
  access: MattermostAccess,
  requests: RequestBudget,
  signal: AbortSignal,
): Promise<ConnectorPoll> {
  if (!requests.take(1)) throw new Error("Mattermost could not be read")
  const { headers } = await access.client.me(signal)
  const at = dateOf(headers)
  if (!requests.take(1)) throw new Error("Mattermost could not be read")
  const teams = await access.client.teams(signal)
  if (!requests.take(1)) throw new Error("Mattermost could not be read")
  const channels = await access.client.channels(signal)
  return {
    events: [],
    cursor: json({
      at,
      channels: Object.fromEntries(
        channels.map((channel) => [channel.id, channel.last_post_at ?? 0]),
      ),
      teams: Object.fromEntries(teams.map((team) => [team.id, at])),
    }),
  }
}

export function mattermostEvents(): ConnectorEventSource<MattermostAccess> {
  return {
    kinds: EVENT_KINDS,
    urgency: "immediate",
    intervalMs: 60_000,
    async poll(source, value) {
      const requests = new RequestBudget(MAX_REQUESTS)
      const access = source.connection.access
      const cursor = cursorOf(value)
      if (cursor === undefined) return initialPoll(access, requests, source.signal)

      if (!requests.take(1)) throw new Error("Mattermost could not be read")
      const { user, headers } = await access.client.me(source.signal)
      const at = dateOf(headers)
      if (!requests.take(1)) throw new Error("Mattermost could not be read")
      const teams = await access.client.teams(source.signal)
      if (!requests.take(1)) throw new Error("Mattermost could not be read")
      const channels = await access.client.channels(source.signal)
      const rules = mentionRulesOf(user)
      const gaps = new Set<string>()
      const candidates = new Map<string, Candidate>()
      const nextTeams = new Map<string, number>()
      const nextChannels = new Map<string, number>()
      const channelById = new Map(channels.map((channel) => [channel.id, channel]))
      const teamNames = new Map(teams.map((team) => [team.id, teamNameOf(team)]))
      for (const team of teams) nextTeams.set(team.id, cursor.teams[team.id] ?? cursor.at)
      for (const channel of channels) {
        nextChannels.set(channel.id, cursor.channels[channel.id] ?? cursor.at)
      }

      for (const team of teams) {
        const baseline = cursor.teams[team.id] ?? cursor.at
        const threadBaseline = Math.max(0, baseline - OVERLAP_MS)
        let teamComplete = true
        let page = 0
        let threadPageLimitHit = false
        while (!threadPageLimitHit) {
          if (!requests.take(1)) {
            teamComplete = false
            gaps.add(LIMIT_GAP)
            break
          }
          let found: MattermostUserThreads
          try {
            found = await access.client.userThreads(
              team.id,
              threadBaseline,
              page,
              THREAD_LIST_PAGE,
              source.signal,
            )
          } catch (error) {
            if (gone(error)) {
              teamComplete = false
              gaps.add(THREAD_GAP)
              break
            }
            throw error
          }
          const threads = found.threads ?? []
          for (const thread of threads) {
            if ((thread.last_reply_at ?? 0) <= threadBaseline) continue
            const outcome = await readThreadReplies(
              access,
              thread,
              threadBaseline,
              source.signal,
              requests,
              rules,
              channelById,
              teamNames.get(team.id),
              candidates,
              gaps,
            )
            if (!outcome) {
              teamComplete = false
              threadPageLimitHit = true
              break
            }
          }
          if (threadPageLimitHit) break
          if (threads.length < THREAD_LIST_PAGE) break
          if (found.total !== undefined && found.total <= (page + 1) * THREAD_LIST_PAGE) break
          page += 1
        }
        if (teamComplete) nextTeams.set(team.id, at)
      }

      for (const channel of channels) {
        const baseline = cursor.channels[channel.id] ?? cursor.at
        if ((channel.last_post_at ?? 0) <= baseline) continue
        if (!requests.take(1)) {
          gaps.add(LIMIT_GAP)
          break
        }
        let page: PostPage
        try {
          page = await access.client.channelPosts(channel.id, { since: baseline }, source.signal)
        } catch (error) {
          if (gone(error)) {
            gaps.add(CHANNEL_GAP)
            continue
          }
          throw error
        }
        const teamName = teamNames.get(channel.team_id ?? "")
        for (const post of page.items) {
          if (post.create_at <= baseline) continue
          if ((post.delete_at ?? 0) !== 0) continue
          if (isSystemPost(post)) continue
          const kind = postKindOf(post, channel, rules)
          if (kind === undefined) continue
          put(candidates, { post, kind, channel, teamName })
        }
        const newest = page.items.reduce(
          (max, post) => Math.max(max, post.create_at),
          Number.NEGATIVE_INFINITY,
        )
        const next =
          page.items.length === 0 ? (channel.last_post_at ?? baseline) : Math.max(baseline, newest)
        nextChannels.set(channel.id, next)
        if (page.items.length >= 1000 || page.hasNext) gaps.add(CHANNEL_LIMIT_GAP)
      }

      const ordered = [...candidates.values()].sort(
        (left, right) =>
          left.post.create_at - right.post.create_at || left.post.id.localeCompare(right.post.id),
      )
      let usernames = new Map<string, string>()
      if (ordered.length > 0) {
        const ids = [...new Set(ordered.map((candidate) => candidate.post.user_id))]
        if (requests.take(0)) {
          const users = await access.client.usersByIds(ids, source.signal)
          usernames = new Map(users.map((entry) => [entry.id, entry.username]))
        } else {
          gaps.add(LIMIT_GAP)
        }
      }
      const events: ConnectorEvent[] = ordered.map((candidate) => {
        const post = candidate.post
        const username = usernames.get(post.user_id) ?? post.user_id
        const rootId = post.root_id ?? ""
        return {
          key: `mattermost:${post.id}`,
          kind: candidate.kind,
          occurredAt: post.create_at,
          summary: summaryOf(candidate, username),
          ref: {
            post_id: post.id,
            channel_id: post.channel_id,
            root_id: rootId === "" ? null : rootId,
          },
          ...(post.user_id === user.id ? { own: true } : {}),
        }
      })
      const gap = gaps.size === 0 ? undefined : [...gaps].join(" ")
      const nextCursor: Cursor = {
        at,
        channels: Object.fromEntries(nextChannels),
        teams: Object.fromEntries(nextTeams),
      }
      return {
        events,
        cursor: json(nextCursor),
        ...(gap === undefined ? {} : { gap }),
      }
    },
  }
}

async function readThreadReplies(
  access: MattermostAccess,
  thread: MattermostUserThread,
  baseline: number,
  signal: AbortSignal,
  requests: RequestBudget,
  rules: ReturnType<typeof mentionRulesOf>,
  channelById: ReadonlyMap<string, MattermostChannel>,
  teamName: string | undefined,
  candidates: Map<string, Candidate>,
  gaps: Set<string>,
): Promise<boolean> {
  let fromPost: string | undefined
  let fromCreateAt: number | undefined
  let first = true
  while (true) {
    if (!requests.take(1)) {
      gaps.add(LIMIT_GAP)
      return false
    }
    let page: PostPage
    try {
      page = await access.client.threadPosts(
        thread.id,
        {
          perPage: MAX_THREAD_PAGE,
          direction: "down",
          fromCreateAt: first ? baseline : (fromCreateAt ?? baseline),
          ...(fromPost === undefined ? {} : { fromPost }),
        },
        signal,
      )
    } catch (error) {
      if (gone(error)) {
        gaps.add(THREAD_GAP)
        return true
      }
      throw error
    }
    for (const post of page.items) {
      if ((post.root_id ?? "") !== thread.id) continue
      if (post.create_at <= baseline) continue
      if ((post.delete_at ?? 0) !== 0) continue
      if (isSystemPost(post)) continue
      const channel = channelById.get(post.channel_id)
      const kind = mentionsMe(post.message ?? "", rules)
        ? MATTERMOST_MENTION
        : MATTERMOST_THREAD_REPLY
      put(candidates, { post, kind, channel, teamName })
    }
    const last = page.items.at(-1)
    if (!page.hasNext || last === undefined) return true
    if (fromCreateAt === last.create_at && fromPost === last.id) {
      gaps.add(LIMIT_GAP)
      return false
    }
    fromCreateAt = last.create_at
    fromPost = last.id
    first = false
  }
}
