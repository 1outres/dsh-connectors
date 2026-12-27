import type { ConnectorTool } from "@loutres/dsh-connectors/contract"
import { json } from "../../../mail/library"
import { accessOf, type MattermostAccess } from "../access"
import { MattermostError } from "../mattermost/failure"
import {
  type ChannelFacts,
  channelData,
  channelFactsOf,
  type UserFacts,
  userFactsOf,
} from "../model/facts"
import {
  ChannelMembershipSnapshotSchema,
  DirectChannelSnapshotSchema,
  GroupChannelSnapshotSchema,
  shownSnapshot,
  snapshotOf,
} from "../model/snapshot"
import { channelKind, channelLabel, userLabel } from "../model/text"
import { tool } from "./kit"

function textOf(value: string, name: string): string {
  const text = value.trim()
  if (text === "") throw new Error(`${name} must not be empty`)
  return text
}

function othersOf(value: readonly string[]): readonly string[] {
  if (value.length < 2 || value.length > 7) {
    throw new Error("user_ids must name 2 to 7 people other than this account")
  }
  const ids = value.map((id) => id.trim())
  if (ids.some((id) => id === "")) throw new Error("user_ids must not contain an empty id")
  if (new Set(ids).size !== ids.length) throw new Error("user_ids must not repeat a user")
  return ids
}

async function liveUsers(
  access: MattermostAccess,
  ids: readonly string[],
  signal: AbortSignal,
): Promise<Map<string, UserFacts>> {
  const users = await access.client.usersByIds(ids, signal)
  return new Map(
    users.filter((user) => (user.delete_at ?? 0) === 0).map((user) => [user.id, userFactsOf(user)]),
  )
}

async function liveUser(
  access: MattermostAccess,
  id: string,
  signal: AbortSignal,
): Promise<UserFacts> {
  const found = await liveUsers(access, [id], signal)
  const user = found.get(id)
  if (user === undefined) throw new Error(`there is no Mattermost user ${id}`)
  return user
}

function gone(error: unknown): boolean {
  return (
    error instanceof MattermostError &&
    (error.failure.kind === "not-found" || error.failure.kind === "forbidden")
  )
}

async function channelOrGone(
  access: MattermostAccess,
  channelId: string,
  signal: AbortSignal,
): Promise<ChannelFacts | undefined> {
  try {
    return await channelFactsOf(access.client, channelId, access.me.id, signal)
  } catch (error) {
    if (gone(error)) return undefined
    throw error
  }
}

function channelAvailable(channel: ChannelFacts | undefined): channel is ChannelFacts {
  return (
    channel !== undefined &&
    channel.deleteAt === 0 &&
    (channel.teamDeleteAt === null || channel.teamDeleteAt === 0)
  )
}

export function channelTools(): ConnectorTool<MattermostAccess, undefined>[] {
  return [
    tool({
      name: "mattermost_join_channel",
      description:
        "Join a public Mattermost channel. Asks the user first, and joins only if the channel is still public, not archived, and this account has not joined it. After joining, this account can read its posts and receive mentions.",
      parameters: {
        channel_id: { type: "string", required: true, description: "The public channel's id." },
      },
      permission: { default: "ask" },
      exclusive: "channel",
      async snapshot(args, run) {
        const channelId = textOf(args.channel_id, "channel_id")
        const access = accessOf(run)
        const channel = await channelFactsOf(access.client, channelId, access.me.id, run.signal)
        if (channel.type !== "O") throw new Error("only public channels can be joined")
        if (
          channel.deleteAt !== 0 ||
          (channel.teamDeleteAt !== null && channel.teamDeleteAt !== 0)
        ) {
          throw new Error("this channel or its team is archived")
        }
        const member = await access.client.channelMember(channelId, access.me.id, run.signal)
        if (member !== undefined)
          throw new Error("this account is already a member of this channel")
        return json({ channel, member: false })
      },
      preview(_args, snapshot) {
        const shown = snapshotOf(ChannelMembershipSnapshotSchema, snapshot)
        return {
          title: "Join this Mattermost channel?",
          fields: [
            { label: "Channel", value: channelLabel(shown.channel) },
            { label: "Team", value: shown.channel.teamName ?? "no team" },
            { label: "Type", value: channelKind(shown.channel.type) },
            {
              label: "After joining",
              value: "This account can read the channel's posts and receive mentions.",
            },
          ],
        }
      },
      async recheck(_args, run) {
        const shown = shownSnapshot(ChannelMembershipSnapshotSchema, run)
        const access = accessOf(run)
        const channel = await channelOrGone(access, shown.channel.id, run.signal)
        if (!channelAvailable(channel) || channel.type !== "O") {
          return {
            proceed: false,
            reason: "the channel changed or is no longer available after it was shown for approval",
          }
        }
        const member = await access.client.channelMember(channel.id, access.me.id, run.signal)
        return member === undefined
          ? { proceed: true }
          : {
              proceed: false,
              reason: "this account joined the channel after it was shown for approval",
            }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const channel = await channelFactsOf(
          access.client,
          textOf(args.channel_id, "channel_id"),
          access.me.id,
          run.signal,
        )
        await access.client.joinChannel(channel.id, access.me.id, run.signal)
        return {
          text: `Joined ${channelLabel(channel)}.`,
          data: { channel: channelData(channel) },
        }
      },
    }),
    tool({
      name: "mattermost_leave_channel",
      description:
        "Leave a public or private Mattermost channel. Direct and group messages cannot be left. Asks the user first, and leaves only if the channel still exists and this account is still a member. After leaving, this account can no longer see the channel's posts or mentions.",
      parameters: {
        channel_id: {
          type: "string",
          required: true,
          description: "The public or private channel's id.",
        },
      },
      permission: { default: "ask" },
      exclusive: "channel",
      async snapshot(args, run) {
        const channelId = textOf(args.channel_id, "channel_id")
        const access = accessOf(run)
        const channel = await channelFactsOf(access.client, channelId, access.me.id, run.signal)
        if (channel.type !== "O" && channel.type !== "P") {
          throw new Error("direct and group messages cannot be left")
        }
        const member = await access.client.channelMember(channelId, access.me.id, run.signal)
        if (member === undefined) {
          throw new Error("this account is not a member of this channel")
        }
        return json({ channel, member: true })
      },
      preview(_args, snapshot) {
        const shown = snapshotOf(ChannelMembershipSnapshotSchema, snapshot)
        return {
          title: "Leave this Mattermost channel?",
          fields: [
            { label: "Channel", value: channelLabel(shown.channel) },
            { label: "Team", value: shown.channel.teamName ?? "no team" },
            { label: "Type", value: channelKind(shown.channel.type) },
            {
              label: "After leaving",
              value: "This account can no longer see the channel's posts or mentions.",
            },
          ],
        }
      },
      async recheck(_args, run) {
        const shown = shownSnapshot(ChannelMembershipSnapshotSchema, run)
        const access = accessOf(run)
        const channel = await channelOrGone(access, shown.channel.id, run.signal)
        if (channel === undefined) {
          return {
            proceed: false,
            reason: "the channel is no longer available after it was shown for approval",
          }
        }
        const member = await access.client.channelMember(channel.id, access.me.id, run.signal)
        return member === undefined
          ? {
              proceed: false,
              reason: "this account is no longer a member of the channel",
            }
          : { proceed: true }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const channel = await channelFactsOf(
          access.client,
          textOf(args.channel_id, "channel_id"),
          access.me.id,
          run.signal,
        )
        await access.client.leaveChannel(channel.id, access.me.id, run.signal)
        return {
          text: `Left ${channelLabel(channel)}.`,
          data: { channel: channelData(channel) },
        }
      },
    }),
    tool({
      name: "mattermost_create_direct_channel",
      description:
        "Start a direct message channel with one other Mattermost user. Asks the user first, and creates it only if the other user still exists. Only the two people can see it.",
      parameters: {
        user_id: { type: "string", required: true, description: "The other user's id." },
      },
      permission: { default: "ask" },
      exclusive: "channel",
      async snapshot(args, run) {
        const userId = textOf(args.user_id, "user_id")
        const access = accessOf(run)
        if (userId === access.me.id) throw new Error("a direct message needs another user")
        const user = await liveUser(access, userId, run.signal)
        return json({ user })
      },
      preview(_args, snapshot) {
        const shown = snapshotOf(DirectChannelSnapshotSchema, snapshot)
        return {
          title: `Start a direct message with @${shown.user.username}?`,
          fields: [
            { label: "User", value: userLabel(shown.user) },
            { label: "Who can see it", value: "Only the two of you." },
          ],
        }
      },
      async recheck(_args, run) {
        const shown = shownSnapshot(DirectChannelSnapshotSchema, run)
        const found = await liveUsers(accessOf(run), [shown.user.id], run.signal)
        return found.has(shown.user.id)
          ? { proceed: true }
          : { proceed: false, reason: "the other user is no longer available" }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const userId = textOf(args.user_id, "user_id")
        const channel = await access.client.createDirectChannel([access.me.id, userId], run.signal)
        const facts = await channelFactsOf(access.client, channel.id, access.me.id, run.signal)
        return {
          text: `Started ${channelLabel(facts)}.`,
          data: { channel: channelData(facts) },
        }
      },
    }),
    tool({
      name: "mattermost_create_group_channel",
      description:
        "Start a group message channel with 2 to 7 other Mattermost users. Asks the user first, and creates it only if all of them still exist. Only the participants can see it.",
      parameters: {
        user_ids: {
          type: "array",
          items: { type: "string" },
          required: true,
          description: "The ids of 2 to 7 other users.",
        },
      },
      permission: { default: "ask" },
      exclusive: "channel",
      async snapshot(args, run) {
        const ids = othersOf(args.user_ids)
        const access = accessOf(run)
        if (ids.includes(access.me.id)) {
          throw new Error("user_ids must not include this account")
        }
        const found = await liveUsers(access, ids, run.signal)
        for (const id of ids) {
          if (!found.has(id)) throw new Error(`there is no Mattermost user ${id}`)
        }
        const users = ids.map((id) => found.get(id))
        return json({ users: users.filter((user): user is UserFacts => user !== undefined) })
      },
      preview(_args, snapshot) {
        const shown = snapshotOf(GroupChannelSnapshotSchema, snapshot)
        return {
          title: `Start a group message with ${shown.users.map((user) => `@${user.username}`).join(", ")}?`,
          fields: [
            { label: "Users", value: shown.users.map(userLabel).join(", ") },
            { label: "Who can see it", value: "Only the participants." },
          ],
        }
      },
      async recheck(_args, run) {
        const shown = shownSnapshot(GroupChannelSnapshotSchema, run)
        const ids = shown.users.map((user) => user.id)
        const found = await liveUsers(accessOf(run), ids, run.signal)
        return ids.every((id) => found.has(id))
          ? { proceed: true }
          : { proceed: false, reason: "a participant is no longer available" }
      },
      async execute(args, run) {
        const access = accessOf(run)
        const ids = othersOf(args.user_ids)
        const channel = await access.client.createGroupChannel([access.me.id, ...ids], run.signal)
        const facts = await channelFactsOf(access.client, channel.id, access.me.id, run.signal)
        return {
          text: `Started ${channelLabel(facts)}.`,
          data: { channel: channelData(facts) },
        }
      },
    }),
  ]
}
