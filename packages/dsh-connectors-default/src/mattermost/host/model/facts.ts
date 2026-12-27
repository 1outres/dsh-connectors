import type {
  MattermostChannel,
  MattermostFileInfo,
  MattermostPost,
  MattermostTeam,
  MattermostUser,
} from "../mattermost/answers"
import type { MattermostClient } from "../mattermost/client"

export interface UserFacts {
  readonly id: string
  readonly username: string
  readonly name: string
  readonly nickname?: string
}

export interface TeamFacts {
  readonly id: string
  readonly name: string
  readonly displayName: string
  readonly description: string
}

export interface FileFacts {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly mimeType: string
  readonly userId: string | null
}

export interface ChannelFacts {
  readonly id: string
  readonly name: string
  readonly displayName: string
  readonly type: string
  readonly teamId: string
  readonly teamName: string | null
  readonly teamDeleteAt: number | null
  readonly deleteAt: number
  readonly audience: readonly UserFacts[]
}

export interface PostFacts {
  readonly id: string
  readonly channelId: string
  readonly rootId: string | null
  readonly userId: string
  readonly author: string
  readonly message: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly deleteAt: number
  readonly type: string
  readonly replyCount: number
  readonly files: readonly FileFacts[]
}

export function userFactsOf(user: MattermostUser): UserFacts {
  const full = [user.first_name ?? "", user.last_name ?? ""].filter((part) => part !== "").join(" ")
  const name = full === "" ? (user.nickname ?? "") : full
  return {
    id: user.id,
    username: user.username,
    name: name === "" ? user.username : name,
    ...(user.nickname === undefined || user.nickname === null || user.nickname === ""
      ? {}
      : { nickname: user.nickname }),
  }
}

export function teamFactsOf(team: MattermostTeam): TeamFacts {
  return {
    id: team.id,
    name: team.name,
    displayName: team.display_name === "" ? team.name : team.display_name,
    description: team.description ?? "",
  }
}

export function fileFactsOf(file: MattermostFileInfo): FileFacts {
  return {
    id: file.id,
    name: file.name,
    size: file.size,
    mimeType: file.mime_type,
    userId: file.user_id ?? null,
  }
}

export function postFactsOf(
  post: MattermostPost,
  users: ReadonlyMap<string, UserFacts>,
): PostFacts {
  const rootId = post.root_id ?? ""
  return {
    id: post.id,
    channelId: post.channel_id,
    rootId: rootId === "" ? null : rootId,
    userId: post.user_id,
    author: users.get(post.user_id)?.username ?? post.user_id,
    message: post.message ?? "",
    createdAt: post.create_at,
    updatedAt: post.update_at,
    deleteAt: post.delete_at ?? 0,
    type: post.type ?? "",
    replyCount: post.reply_count ?? 0,
    files: (post.metadata?.files ?? []).map(fileFactsOf),
  }
}

export function userMapOf(users: readonly MattermostUser[]): Map<string, UserFacts> {
  return new Map(users.map((user) => [user.id, userFactsOf(user)]))
}

export async function lookupUsers(
  client: MattermostClient,
  userIds: readonly string[],
  signal: AbortSignal,
): Promise<Map<string, UserFacts>> {
  const ids = [...new Set(userIds.filter((id) => id !== ""))]
  if (ids.length === 0) return new Map()
  const users = await client.usersByIds(ids, signal)
  return userMapOf(users)
}

export async function requiredUsers(
  client: MattermostClient,
  userIds: readonly string[],
  signal: AbortSignal,
): Promise<Map<string, UserFacts>> {
  const users = await lookupUsers(client, userIds, signal)
  for (const id of new Set(userIds)) {
    if (!users.has(id)) throw new Error(`there is no Mattermost user ${id}`)
  }
  return users
}

export async function channelFactsOf(
  client: MattermostClient,
  channelId: string,
  meId: string,
  signal: AbortSignal,
): Promise<ChannelFacts> {
  const channel = await client.channel(channelId, signal)
  let teamName: string | null = null
  let teamDeleteAt: number | null = null
  if ((channel.team_id ?? "") !== "") {
    const team = await client.team(channel.team_id ?? "", signal)
    teamName = team.display_name === "" ? team.name : team.display_name
    teamDeleteAt = team.delete_at ?? 0
  }
  let audience: UserFacts[] = []
  if (channel.type === "D" || channel.type === "G") {
    const members = await client.channelMembers(channel.id, signal)
    const ids = members.map((member) => member.user_id).filter((id) => id !== meId)
    const users = await lookupUsers(client, ids, signal)
    audience = ids
      .map((id) => users.get(id))
      .filter((user): user is UserFacts => user !== undefined)
  }
  return {
    id: channel.id,
    name: channel.name ?? "",
    displayName: channel.display_name ?? "",
    type: channel.type,
    teamId: channel.team_id ?? "",
    teamName,
    teamDeleteAt,
    deleteAt: channel.delete_at ?? 0,
    audience,
  }
}

export function channelNameOf(channel: MattermostChannel): string {
  const name = channel.name ?? ""
  if (name !== "") return name
  const display = channel.display_name ?? ""
  return display === "" ? channel.id : display
}

export function channelData(facts: ChannelFacts): {
  id: string
  name: string
  displayName: string
  type: string
  teamId: string
  teamName: string | null
  teamDeleteAt: number | null
  deleteAt: number
  audience: readonly { id: string; username: string; name: string }[]
} {
  return {
    id: facts.id,
    name: facts.name,
    displayName: facts.displayName,
    type: facts.type,
    teamId: facts.teamId,
    teamName: facts.teamName,
    teamDeleteAt: facts.teamDeleteAt,
    deleteAt: facts.deleteAt,
    audience: facts.audience.map(userData),
  }
}

export function teamData(facts: TeamFacts): {
  id: string
  name: string
  displayName: string
  description: string
} {
  return {
    id: facts.id,
    name: facts.name,
    displayName: facts.displayName,
    description: facts.description,
  }
}

export function userData(facts: UserFacts): { id: string; username: string; name: string } {
  return { id: facts.id, username: facts.username, name: facts.name }
}

export function fileData(facts: FileFacts): {
  id: string
  name: string
  size: number
  mimeType: string
} {
  return { id: facts.id, name: facts.name, size: facts.size, mimeType: facts.mimeType }
}

export function postData(facts: PostFacts): {
  id: string
  channelId: string
  rootId: string | null
  userId: string
  author: string
  message: string
  createdAt: number
  updatedAt: number
  type: string
  replyCount: number
  files: readonly { id: string; name: string; size: number; mimeType: string }[]
} {
  return {
    id: facts.id,
    channelId: facts.channelId,
    rootId: facts.rootId,
    userId: facts.userId,
    author: facts.author,
    message: facts.message,
    createdAt: facts.createdAt,
    updatedAt: facts.updatedAt,
    type: facts.type,
    replyCount: facts.replyCount,
    files: facts.files.map(fileData),
  }
}
