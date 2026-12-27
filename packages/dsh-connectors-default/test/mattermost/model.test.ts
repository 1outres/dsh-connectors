import { describe, expect, it } from "vitest"
import type { MattermostUser } from "../../src/mattermost/host/mattermost/answers"
import {
  channelMentionsOf,
  mentionRulesOf,
  mentionsMe,
} from "../../src/mattermost/host/model/mentions"
import { snippet } from "../../src/mattermost/host/model/text"

const policy = {
  channel: "true",
  mention_keys: " alice-team , @second ",
  first_name: "true",
}

const user = (notify_props: Partial<typeof policy> = {}): MattermostUser => ({
  id: "user-alice",
  username: "alice",
  first_name: "Alice",
  notify_props: { ...policy, ...notify_props },
})

describe("Mattermost mention detection", () => {
  it("matches the username, channel mentions, mention keys and the first name", () => {
    const rules = mentionRulesOf(user())
    for (const text of [
      "@alice hello",
      "@ALICE hello",
      "hello @channel",
      "hello @all",
      "hello @here",
      "alice-team hello",
      "ALICE-TEAM hello",
      "@second hello",
      "Alice hello",
      "hello @alice:",
      "hello @alice.",
      "hello @alice!",
    ]) {
      expect(mentionsMe(text, rules)).toBe(true)
    }
  })

  it("needs the right case for the first name and the mention key", () => {
    const rules = mentionRulesOf(user())
    expect(mentionsMe("alice hello", rules)).toBe(false)
    expect(mentionsMe("ALICE hello", rules)).toBe(false)
    expect(mentionsMe("Alice hello", rules)).toBe(true)
    expect(mentionsMe("not@alice", rules)).toBe(false)
    expect(mentionsMe("alice@example.com", rules)).toBe(false)
    expect(mentionsMe(":alice:", rules)).toBe(false)
  })

  it("does not look inside code, link destinations or URLs", () => {
    const rules = mentionRulesOf(user())
    for (const text of [
      "`@alice`",
      "```\n@alice\n```",
      "~~~\n@alice\n~~~",
      "[docs](https://example.com/@alice)",
      "https://example.com/@alice",
      "mailto:alice@example.com",
    ]) {
      expect(mentionsMe(text, rules)).toBe(false)
    }
    expect(mentionsMe("see `code` then @alice", rules)).toBe(true)
  })

  it("turns channel mentions off, and first names off, from notify_props", () => {
    const noChannel = mentionRulesOf(user({ channel: "false" }))
    expect(mentionsMe("hello @channel", noChannel)).toBe(false)
    expect(mentionsMe("hello @alice", noChannel)).toBe(true)
    const noFirstName = mentionRulesOf(user({ first_name: "false" }))
    expect(mentionsMe("Alice hello", noFirstName)).toBe(false)
    expect(mentionsMe("alice-team hello", noFirstName)).toBe(true)
  })

  it("lists channel mentions once and ignores code", () => {
    expect(channelMentionsOf("@here @all @channel @all `@channel`")).toEqual([
      "@channel",
      "@all",
      "@here",
    ])
    expect(channelMentionsOf("ordinary @alice")).toEqual([])
  })

  it("truncates a message excerpt to 160 characters on one line", () => {
    expect(snippet("a\nb   c")).toBe("a b c")
    const long = snippet("x".repeat(200))
    expect(long).toHaveLength(160)
    expect(long.endsWith("…")).toBe(true)
  })
})
