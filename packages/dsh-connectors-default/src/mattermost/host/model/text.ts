import { sizeLabel } from "../../../mail/library"
import type { ChannelFacts, FileFacts, PostFacts, UserFacts } from "./facts"

export function snippet(text: string, max = 160): string {
  const line = text.replace(/\s+/g, " ").trim()
  return line.length <= max ? line : `${line.slice(0, max - 1)}…`
}

export function timeText(ms: number): string {
  return new Date(ms).toISOString()
}

export function userLabel(user: UserFacts): string {
  return user.name === "" || user.name === user.username
    ? `@${user.username}`
    : `${user.name} (@${user.username})`
}

export function audienceLabel(audience: readonly UserFacts[]): string {
  return audience.map((user) => `@${user.username}`).join(", ")
}

export function channelLabel(channel: ChannelFacts): string {
  const team = channel.teamName === null || channel.teamName === "" ? "" : ` · ${channel.teamName}`
  switch (channel.type) {
    case "D":
      return channel.audience.length === 0
        ? "Direct message"
        : `Direct message with ${audienceLabel(channel.audience)}`
    case "G":
      return channel.audience.length === 0
        ? "Group message"
        : `Group message with ${audienceLabel(channel.audience)}`
    case "P":
      return `#${channel.name} (private channel)${team}`
    default:
      return `#${channel.name} (public channel)${team}`
  }
}

export function channelKind(type: string): string {
  switch (type) {
    case "D":
      return "direct message"
    case "G":
      return "group message"
    case "P":
      return "private channel"
    default:
      return "public channel"
  }
}

export function fileLabel(file: FileFacts): string {
  return `${file.name} (id ${file.id}, ${sizeLabel(file.size)}, ${file.mimeType})`
}

export function postLine(post: PostFacts): string {
  const message = post.message === "" ? `[${post.type}]` : post.message
  return `[${timeText(post.createdAt)}] @${post.author}: ${message}`
}

export function attachmentLine(post: PostFacts): string {
  if (post.files.length === 0) return ""
  return `Files: ${post.files.map((file) => fileLabel(file)).join(", ")}`
}
