import type { MattermostUser } from "../mattermost/answers"

export interface MentionRules {
  readonly username: string
  readonly mentionKeys: readonly string[]
  readonly firstName: string
  readonly firstNameEnabled: boolean
  readonly channelMentionsEnabled: boolean
}

const TOKEN_SPLIT = /[^:@._\-\p{L}\p{N}]+/u
const LEADING = /^[.\-:_]+/
const TRAILING = /[.\-:_]+$/
const CHANNEL_MENTIONS = ["@channel", "@all", "@here"] as const

function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\]\([^)\n]*\)/g, "]")
    .replace(/<https?:\/\/[^>\s]+>/gi, " ")
    .replace(/<mailto:[^>\s]+>/gi, " ")
    .replace(/https?:\/\/\S+/gi, " ")
}

function tokensOf(text: string): string[] {
  return stripMarkdown(text)
    .split(TOKEN_SPLIT)
    .map((token) => token.trim())
    .filter((token) => token !== "")
    .filter((token) => !(token.startsWith(":") && token.endsWith(":") && token.length > 2))
}

function candidatesOf(token: string): string[] {
  const trimmed = token.replace(LEADING, "").replace(TRAILING, "")
  const candidates = new Set([token, trimmed])
  if (!token.startsWith("@")) {
    for (const part of token.split(/[.\-:]/)) {
      const cleaned = part.replace(LEADING, "").replace(TRAILING, "")
      if (cleaned !== "") candidates.add(cleaned)
    }
  }
  return [...candidates].filter((candidate) => candidate !== "")
}

export function mentionRulesOf(user: MattermostUser): MentionRules {
  const props = user.notify_props ?? {}
  const mentionKeys = (props.mention_keys ?? "")
    .split(",")
    .map((key) => key.trim())
    .filter((key) => key !== "")
  return {
    username: user.username,
    mentionKeys,
    firstName: user.first_name ?? "",
    firstNameEnabled: props.first_name === "true",
    channelMentionsEnabled: props.channel !== "false",
  }
}

function keywordsOf(rules: MentionRules): Set<string> {
  const keywords = new Set<string>()
  keywords.add(`@${rules.username.toLowerCase()}`)
  for (const key of rules.mentionKeys) keywords.add(key.toLowerCase())
  if (rules.channelMentionsEnabled) {
    for (const mention of CHANNEL_MENTIONS) keywords.add(mention)
  }
  return keywords
}

export function mentionsMe(message: string, rules: MentionRules): boolean {
  const keywords = keywordsOf(rules)
  for (const token of tokensOf(message)) {
    for (const candidate of candidatesOf(token)) {
      if (keywords.has(candidate.toLowerCase())) return true
      if (rules.firstNameEnabled && candidate === rules.firstName) return true
    }
  }
  return false
}

export function channelMentionsOf(message: string): readonly string[] {
  const found = new Set<string>()
  for (const token of tokensOf(message)) {
    for (const candidate of candidatesOf(token)) {
      const lower = candidate.toLowerCase()
      if (CHANNEL_MENTIONS.includes(lower as (typeof CHANNEL_MENTIONS)[number])) found.add(lower)
    }
  }
  return CHANNEL_MENTIONS.filter((mention) => found.has(mention))
}
