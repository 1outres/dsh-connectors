import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { bounded, untrusted } from "../../../mail/library"
import { accessOf, type MattermostAccess } from "../access"
import type { MattermostChannel } from "../mattermost/answers"
import { MattermostError } from "../mattermost/failure"
import {
  channelData,
  channelFactsOf,
  channelNameOf,
  lookupUsers,
  type PostFacts,
  postData,
  postFactsOf,
  teamData,
  teamFactsOf,
  type UserFacts,
  userData,
  userFactsOf,
} from "../model/facts"
import { attachmentLine, channelLabel, postLine, snippet, timeText } from "../model/text"
import { DOCUMENT_RESULT_CHARS, LIST_RESULT_CHARS, tool, UNTRUSTED } from "./kit"

function rawChannelLabel(channel: MattermostChannel, teamName: string | null): string {
  const team = teamName === null || teamName === "" ? "" : ` · ${teamName}`
  const name = channelNameOf(channel)
  switch (channel.type) {
    case "D":
      return `Direct message (${name})`
    case "G":
      return `Group message (${name})`
    case "P":
      return `#${name} (private channel)${team}`
    default:
      return `#${name} (public channel)${team}`
  }
}

function listedChannel(
  channel: MattermostChannel,
  teamName: string | null,
  lastPostAt: number,
): {
  id: string
  name: string
  displayName: string
  type: string
  teamId: string
  teamName: string | null
  lastPostAt: number
} {
  return {
    id: channel.id,
    name: channel.name ?? "",
    displayName: channel.display_name ?? "",
    type: channel.type,
    teamId: channel.team_id ?? "",
    teamName,
    lastPostAt,
  }
}

function channelLine(
  channel: MattermostChannel,
  teamName: string | null,
  lastPostAt: number,
): string {
  return `- ${rawChannelLabel(channel, teamName)} (id ${channel.id}, last post ${lastPostAt === 0 ? "none" : timeText(lastPostAt)})`
}

function postText(post: PostFacts): string[] {
  const lines = [postLine(post)]
  const files = attachmentLine(post)
  if (files !== "") lines.push(files)
  if (post.rootId !== null) lines.push(`  ↳ root ${post.rootId}`)
  if (post.replyCount > 0) lines.push(`  Replies: ${post.replyCount}`)
  return lines
}

function userLine(user: UserFacts): string {
  return `- ${user.name} (@${user.username}) (id ${user.id})`
}

function maxLimit(value: number | undefined, max: number, byDefault: number): number {
  return bounded(value, 1, max, byDefault, "limit")
}

export function readingTools(): ConnectorTool<MattermostAccess, undefined>[] {
  return [
    tool({
      name: "mattermost_list_teams",
      description: `List the Mattermost teams this account belongs to, with each team's id, name, display name and description. ${UNTRUSTED}`,
      parameters: {},
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: () => ({ title: "List Mattermost teams?", fields: [] }),
      async execute(_args, run) {
        const teams = (await accessOf(run).client.teams(run.signal))
          .map(teamFactsOf)
          .sort((left, right) => left.displayName.localeCompare(right.displayName))
        if (teams.length === 0) {
          return { text: "No Mattermost teams are visible to this account.", data: { teams: [] } }
        }
        const lines = teams.map((team) => {
          const description = team.description === "" ? "" : ` — ${snippet(team.description)}`
          return `- ${team.displayName} (${team.name}) (id ${team.id})${description}`
        })
        return {
          text: untrusted("Mattermost teams", lines.join("\n")),
          data: { teams: teams.map(teamData) },
        }
      },
    }),
    tool({
      name: "mattermost_list_channels",
      description: `List the Mattermost channels this account has joined, with each channel's id, name, display name, type and team. The list is sorted by the newest post. With team_id it lists only that team's channels. Without team_id it also lists direct messages, which belong to no team. ${UNTRUSTED}`,
      parameters: {
        team_id: { type: "string", description: "Only channels of this team." },
        limit: {
          type: "integer",
          description: "How many channels to return, from 1 to 200. Default 100.",
        },
        offset: {
          type: "integer",
          description: "How many channels to skip, from 0. Default 0.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Mattermost channels?",
        fields: [
          { label: "Team", value: args.team_id ?? "all teams and direct messages" },
          { label: "Limit", value: String(args.limit ?? 100) },
          { label: "Offset", value: String(args.offset ?? 0) },
        ],
      }),
      async execute(args, run) {
        const access = accessOf(run)
        const limit = maxLimit(args.limit, 200, 100)
        const offset = args.offset ?? 0
        if (!Number.isSafeInteger(offset) || offset < 0) {
          throw new Error("offset must be a whole number from 0")
        }
        const teamId = args.team_id
        let channels: MattermostChannel[]
        let teamNameOf: (channel: MattermostChannel) => string | null
        if (teamId === undefined) {
          const teams = await access.client.teams(run.signal)
          const all = await access.client.channels(run.signal)
          const names = new Map(
            teams.map((team) => [
              team.id,
              team.display_name === "" ? team.name : team.display_name,
            ]),
          )
          channels = [...all]
          teamNameOf = (channel) => names.get(channel.team_id ?? "") ?? null
        } else {
          const team = await access.client.team(teamId, run.signal)
          const owned = await access.client.teamChannels(teamId, run.signal)
          const teamName = team.display_name === "" ? team.name : team.display_name
          channels = [...owned]
          teamNameOf = () => teamName
        }
        channels.sort((left, right) => {
          const byTime = (right.last_post_at ?? 0) - (left.last_post_at ?? 0)
          if (byTime !== 0) return byTime
          return (left.name ?? "").localeCompare(right.name ?? "")
        })
        const total = channels.length
        const shown = channels.slice(offset, offset + limit)
        if (shown.length === 0) {
          return {
            text:
              total === 0
                ? "No Mattermost channels are visible to this account."
                : `No channels on this page. There are ${total} channels in all.`,
            data: { channels: [], total, offset, limit },
          }
        }
        const lines = shown.map((channel) => {
          const teamName = teamNameOf(channel)
          return channelLine(channel, teamName, channel.last_post_at ?? 0)
        })
        const data = shown.map((channel) => {
          const teamName = teamNameOf(channel)
          return listedChannel(channel, teamName, channel.last_post_at ?? 0)
        })
        return {
          text: untrusted(
            `Mattermost channels ${offset + 1}-${offset + shown.length} of ${total}`,
            lines.join("\n"),
          ),
          data: { channels: data, total, offset, limit },
        }
      },
    }),
    tool({
      name: "mattermost_search_channels",
      description: `Search the public channels of a Mattermost team by words in their name, display name or purpose. ${UNTRUSTED}`,
      parameters: {
        team_id: { type: "string", required: true, description: "The team to search in." },
        term: { type: "string", required: true, description: "The words to look for." },
        limit: {
          type: "integer",
          description: "How many channels to return, from 1 to 200. Default 100.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Search Mattermost channels?",
        fields: [
          { label: "Team", value: args.team_id },
          { label: "Term", value: args.term },
          { label: "Limit", value: String(args.limit ?? 100) },
        ],
      }),
      async execute(args, run) {
        const term = args.term.trim()
        if (term === "") throw new Error("term must not be empty")
        const limit = maxLimit(args.limit, 200, 100)
        const access = accessOf(run)
        const team = await access.client.team(args.team_id, run.signal)
        const found = await access.client.searchChannels(args.team_id, term, run.signal)
        const teamName = team.display_name === "" ? team.name : team.display_name
        const channels = [...found].sort((left, right) =>
          (left.name ?? "").localeCompare(right.name ?? ""),
        )
        const shown = channels.slice(0, limit)
        if (shown.length === 0) {
          return { text: "No Mattermost channels match this search.", data: { channels: [] } }
        }
        return {
          text: untrusted(
            `Mattermost channels matching ${term}`,
            shown
              .map((channel) => channelLine(channel, teamName, channel.last_post_at ?? 0))
              .join("\n"),
          ),
          data: {
            channels: shown.map((channel) =>
              listedChannel(channel, teamName, channel.last_post_at ?? 0),
            ),
          },
        }
      },
    }),
    tool({
      name: "mattermost_read_channel",
      description: `Read the posts of a Mattermost channel, including replies. The posts come in oldest-first order. Use before or after with a post id from the data to read a page further. Before and after cannot both be given. ${UNTRUSTED}`,
      parameters: {
        channel_id: { type: "string", required: true, description: "The channel's id." },
        limit: {
          type: "integer",
          description: "How many posts to return, from 1 to 200. Default 40.",
        },
        before: { type: "string", description: "A post id; return posts older than it." },
        after: { type: "string", description: "A post id; return posts newer than it." },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read Mattermost channel posts?",
        fields: [
          { label: "Channel", value: args.channel_id },
          { label: "Limit", value: String(args.limit ?? 40) },
          ...(args.before === undefined ? [] : [{ label: "Before", value: args.before }]),
          ...(args.after === undefined ? [] : [{ label: "After", value: args.after }]),
        ],
      }),
      async execute(args, run) {
        if (args.before !== undefined && args.after !== undefined) {
          throw new Error("before and after cannot both be given")
        }
        if (args.before !== undefined && args.before.trim() === "") {
          throw new Error("before must not be empty")
        }
        if (args.after !== undefined && args.after.trim() === "") {
          throw new Error("after must not be empty")
        }
        const limit = maxLimit(args.limit, 200, 40)
        const access = accessOf(run)
        const channel = await channelFactsOf(
          access.client,
          args.channel_id,
          access.me.id,
          run.signal,
        )
        const page = await access.client.channelPosts(
          args.channel_id,
          {
            ...(args.before === undefined ? {} : { before: args.before }),
            ...(args.after === undefined ? {} : { after: args.after }),
            perPage: limit,
          },
          run.signal,
        )
        const ordered = [...page.items]
          .filter((post) => (post.delete_at ?? 0) === 0)
          .sort(
            (left, right) => left.create_at - right.create_at || left.id.localeCompare(right.id),
          )
        const users = await lookupUsers(
          access.client,
          ordered.map((post) => post.user_id),
          run.signal,
        )
        const facts = ordered.map((post) => postFactsOf(post, users))
        const oldest = facts[0]
        const newest = facts[facts.length - 1]
        if (facts.length === 0) {
          return {
            text: `No posts are visible in ${channelLabel(channel)}.`,
            data: {
              channel: channelData(channel),
              posts: [],
              pagination: { before: null, after: null, hasNext: page.hasNext },
            },
          }
        }
        const lines = facts.flatMap(postText)
        return {
          text: untrusted(`${channelLabel(channel)} (id ${channel.id})`, lines.join("\n")),
          data: {
            channel: channelData(channel),
            posts: facts.map(postData),
            pagination: {
              before: oldest?.id ?? null,
              after: newest?.id ?? null,
              hasNext: page.hasNext,
            },
          },
        }
      },
    }),
    tool({
      name: "mattermost_read_thread",
      description: `Read a Mattermost thread: its root post and its replies, in oldest-first order. post_id may be the root or a reply. The thread's root always comes with the replies. limit is the size of one page. When replies continue, pass the from_post and from_create_at from the data to read the next page. ${UNTRUSTED}`,
      parameters: {
        post_id: { type: "string", required: true, description: "A post in the thread." },
        limit: {
          type: "integer",
          description: "The page size, from 1 to 200. Default 100.",
        },
        from_post: { type: "string", description: "The last reply of the previous page." },
        from_create_at: {
          type: "integer",
          description: "The create_at of the last reply of the previous page.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: DOCUMENT_RESULT_CHARS,
      preview: (args) => ({
        title: "Read a Mattermost thread?",
        fields: [
          { label: "Post", value: args.post_id },
          { label: "Limit", value: String(args.limit ?? 100) },
          ...(args.from_post === undefined ? [] : [{ label: "From post", value: args.from_post }]),
          ...(args.from_create_at === undefined
            ? []
            : [{ label: "From create at", value: String(args.from_create_at) }]),
        ],
      }),
      async execute(args, run) {
        if (args.from_post !== undefined && args.from_create_at === undefined) {
          throw new Error("from_create_at is needed when from_post is given")
        }
        if (args.from_post !== undefined && args.from_post.trim() === "") {
          throw new Error("from_post must not be empty")
        }
        if (
          args.from_create_at !== undefined &&
          (!Number.isSafeInteger(args.from_create_at) || args.from_create_at < 0)
        ) {
          throw new Error("from_create_at must be a whole number from 0")
        }
        const limit = maxLimit(args.limit, 200, 100)
        const access = accessOf(run)
        const requested = await access.client.post(args.post_id, run.signal)
        const rootId = (requested.root_id ?? "") === "" ? requested.id : (requested.root_id ?? "")
        const page = await access.client.threadPosts(
          rootId,
          {
            perPage: limit,
            direction: "down",
            ...(args.from_create_at === undefined ? {} : { fromCreateAt: args.from_create_at }),
            ...(args.from_post === undefined ? {} : { fromPost: args.from_post }),
          },
          run.signal,
        )
        const matchesFrom = (post: (typeof page.items)[number]) => {
          if (args.from_create_at === undefined) return true
          if (post.create_at > args.from_create_at) return true
          return (
            post.create_at === args.from_create_at &&
            args.from_post !== undefined &&
            post.id > args.from_post
          )
        }
        const known = new Set<string>()
        const selected = [...page.items]
          .filter((post) => (post.delete_at ?? 0) === 0)
          .filter((post) => post.id === rootId || post.root_id === rootId)
          .filter(matchesFrom)
          .sort(
            (left, right) => left.create_at - right.create_at || left.id.localeCompare(right.id),
          )
          .filter((post) => {
            if (known.has(post.id)) return false
            known.add(post.id)
            return true
          })
        const pageItems = selected.slice(0, limit)
        let root = pageItems.find((post) => post.id === rootId)
        if (root === undefined) {
          root = requested.id === rootId ? requested : await access.client.post(rootId, run.signal)
        }
        const replies = pageItems.filter((post) => post.id !== rootId)
        const last = pageItems[pageItems.length - 1]
        const more = page.hasNext || selected.length > pageItems.length
        const next =
          more && last !== undefined ? { from_post: last.id, from_create_at: last.create_at } : null
        const users = await lookupUsers(
          access.client,
          [root.user_id, ...replies.map((post) => post.user_id)],
          run.signal,
        )
        const rootFacts = postFactsOf(root, users)
        const replyFacts = replies.map((post) => postFactsOf(post, users))
        const lines = [postLine(rootFacts)]
        const rootFiles = attachmentLine(rootFacts)
        if (rootFiles !== "") lines.push(rootFiles)
        if (replyFacts.length === 0) {
          lines.push("No replies on this page.")
        } else {
          for (const reply of replyFacts) {
            lines.push(`↳ ${postLine(reply)}`)
            const files = attachmentLine(reply)
            if (files !== "") lines.push(`  ${files}`)
          }
        }
        if (next !== null) {
          lines.push(
            `Replies continue. Use from_post ${next.from_post} and from_create_at ${next.from_create_at} to read the next page.`,
          )
        }
        return {
          text: untrusted(`Mattermost thread in channel ${root.channel_id}`, lines.join("\n")),
          data: {
            root: postData(rootFacts),
            replies: replyFacts.map(postData),
            next,
          },
        }
      },
    }),
    tool({
      name: "mattermost_search_messages",
      description: `Search Mattermost posts in the channels this account can read. The terms use Mattermost's search syntax, such as from:, in:, after: and before:. match all needs every word, match any needs one. ${UNTRUSTED}`,
      parameters: {
        terms: { type: "string", required: true, description: "The search words and filters." },
        match: {
          type: "string",
          enum: ["all", "any"],
          description: "all needs every word; any needs one. Default all.",
        },
        page: { type: "integer", description: "The result page, from 0. Default 0." },
        limit: {
          type: "integer",
          description: "How many posts to return, from 1 to 200. Default 60.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Search Mattermost posts?",
        fields: [
          { label: "Terms", value: args.terms },
          { label: "Match", value: args.match ?? "all" },
          { label: "Page", value: String(args.page ?? 0) },
          { label: "Limit", value: String(args.limit ?? 60) },
        ],
      }),
      async execute(args, run) {
        const terms = args.terms.trim()
        if (terms === "") throw new Error("terms must not be empty")
        const limit = maxLimit(args.limit, 200, 60)
        const page = args.page ?? 0
        if (!Number.isSafeInteger(page) || page < 0) {
          throw new Error("page must be a whole number from 0")
        }
        const access = accessOf(run)
        const found = await access.client.searchPosts(
          {
            terms,
            isOrSearch: args.match === "any",
            page,
            perPage: limit,
          },
          run.signal,
        )
        if (found.items.length === 0) {
          return {
            text: "No Mattermost posts match this search.",
            data: { posts: [], hasNext: found.hasNext },
          }
        }
        const channelMap = new Map(
          (await access.client.channels(run.signal)).map((channel) => [channel.id, channel]),
        )
        for (const channelId of new Set(found.items.map((post) => post.channel_id))) {
          if (channelMap.has(channelId)) continue
          try {
            const channel = await access.client.channel(channelId, run.signal)
            channelMap.set(channel.id, channel)
          } catch (error) {
            if (!(error instanceof MattermostError && error.failure.kind === "not-found"))
              throw error
          }
        }
        const users = await lookupUsers(
          access.client,
          found.items.map((post) => post.user_id),
          run.signal,
        )
        const facts = found.items.map((post) => ({
          facts: postFactsOf(post, users),
          channel: channelMap.get(post.channel_id),
        }))
        const lines = facts.flatMap(({ facts: post, channel }) => {
          const label = channel === undefined ? post.channelId : rawChannelLabel(channel, null)
          const message = post.message === "" ? `[${post.type}]` : post.message
          const header = `[${timeText(post.createdAt)}] @${post.author} in ${label} (id ${post.id}): ${message}`
          const files = attachmentLine(post)
          return files === "" ? [header] : [header, files]
        })
        return {
          text: untrusted(`Mattermost search results for ${terms}`, lines.join("\n")),
          data: {
            posts: facts.map(({ facts: post, channel }) => ({
              ...postData(post),
              channelLabel: channel === undefined ? post.channelId : rawChannelLabel(channel, null),
            })),
            hasNext: found.hasNext,
          },
        }
      },
    }),
    tool({
      name: "mattermost_search_users",
      description: `Search Mattermost users by username, full name, nickname or email. Narrow the search with a team or a channel. ${UNTRUSTED}`,
      parameters: {
        term: { type: "string", required: true, description: "The words to look for." },
        team_id: { type: "string", description: "Only users of this team." },
        channel_id: { type: "string", description: "Only users in this channel." },
        limit: {
          type: "integer",
          description: "How many users to return, from 1 to 100. Default 20.",
        },
      },
      permission: { default: "allow" },
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "Search Mattermost users?",
        fields: [
          { label: "Term", value: args.term },
          ...(args.team_id === undefined ? [] : [{ label: "Team", value: args.team_id }]),
          ...(args.channel_id === undefined ? [] : [{ label: "Channel", value: args.channel_id }]),
          { label: "Limit", value: String(args.limit ?? 20) },
        ],
      }),
      async execute(args, run) {
        const term = args.term.trim()
        if (term === "") throw new Error("term must not be empty")
        const limit = maxLimit(args.limit, 100, 20)
        const users = await accessOf(run).client.searchUsers(
          {
            term,
            ...(args.team_id === undefined ? {} : { teamId: args.team_id }),
            ...(args.channel_id === undefined ? {} : { channelId: args.channel_id }),
            limit,
          },
          run.signal,
        )
        if (users.length === 0) {
          return { text: "No Mattermost users match this search.", data: { users: [] } }
        }
        const facts = users.map(userFactsOf)
        return {
          text: untrusted("Mattermost users", facts.map(userLine).join("\n")),
          data: { users: facts.map(userData) },
        }
      },
    }),
  ]
}
