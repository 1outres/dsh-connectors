import type { ConnectorEventSource, ConnectorJson } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import {
  MATTERMOST_DM,
  MATTERMOST_MENTION,
  MATTERMOST_THREAD_REPLY,
} from "../../src/mattermost/host/events"
import { ANN, BOB, BOT, DIRECT, TEAM, TOWN } from "../fakes/fake-mattermost/index.js"
import { type MattermostSetup, mattermostSetup } from "./support/setup"

interface Cursor {
  readonly at: number
  readonly channels: Readonly<Record<string, number>>
  readonly teams: Readonly<Record<string, number>>
}

async function poll(setup: MattermostSetup, cursor?: ConnectorJson) {
  const events = setup.connector.events
  if (events === undefined) throw new Error("the connector has no events")
  const [record] = setup.connectionStore.list()
  if (record === undefined) throw new Error("no connection")
  const opened = await setup.open(record, new AbortController().signal)
  const source = events as ConnectorEventSource<unknown>
  try {
    return await source.poll(
      {
        connection: opened.connection,
        signal: new AbortController().signal,
        settings: {},
      },
      cursor,
    )
  } finally {
    await opened.release()
  }
}

function cursorOf(value: ConnectorJson): Cursor {
  return value as unknown as Cursor
}

describe("Mattermost events", () => {
  it("returns no events on the first poll and sets the cursor from server time and last posts", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "before the first poll",
      create_at: 1_000,
    })
    const first = await poll(setup)
    expect(first.events).toEqual([])
    const cursor = cursorOf(first.cursor)
    expect(cursor.at).toBe(setup.fake.clock.now())
    expect(cursor.channels[TOWN.id]).toBe(1_000)
    expect(cursor.channels[DIRECT.id]).toBe(0)
    expect(cursor.teams[TEAM.id]).toBe(setup.fake.clock.now())
    const source = setup.connector.events
    expect(source?.urgency).toBe("immediate")
    expect(source?.intervalMs).toBe(60_000)
    expect(source?.kinds.map((kind) => kind.kind)).toEqual([
      MATTERMOST_MENTION,
      MATTERMOST_DM,
      MATTERMOST_THREAD_REPLY,
    ])
  })

  it("emits a mention and a direct message with names and references", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.clock.advance(2_000)
    const mention = setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "hello @bot",
    })
    const direct = setup.fake.addPost({
      channel_id: DIRECT.id,
      user_id: ANN.id,
      message: "private hello",
    })
    const polled = await poll(setup, first.cursor)
    expect(polled.events).toEqual([
      {
        key: `mattermost:${mention.id}`,
        kind: MATTERMOST_MENTION,
        occurredAt: mention.create_at,
        summary: "Mention in #town-square (Team One) by @ann: hello @bot",
        ref: { post_id: mention.id, channel_id: TOWN.id, root_id: null },
      },
      {
        key: `mattermost:${direct.id}`,
        kind: MATTERMOST_DM,
        occurredAt: direct.create_at,
        summary: "Direct message from @ann: private hello",
        ref: { post_id: direct.id, channel_id: DIRECT.id, root_id: null },
      },
    ])
    const cursor = cursorOf(polled.cursor)
    expect(cursor.at).toBe(setup.fake.clock.now())
    expect(cursor.channels[TOWN.id]).toBe(mention.create_at)
    expect(cursor.channels[DIRECT.id]).toBe(direct.create_at)
    expect(cursor.teams[TEAM.id]).toBe(setup.fake.clock.now())
  })

  it("emits followed thread replies on 6.1 and 7+ and classifies mentions", async () => {
    for (const version of [undefined, "6.1.0.1.abc.true"]) {
      const setup = await mattermostSetup(version === undefined ? {} : { version })
      await setup.ready()
      const first = await poll(setup)
      setup.fake.clock.advance(2_000)
      const root = setup.fake.addPost({
        channel_id: TOWN.id,
        user_id: ANN.id,
        message: "thread root",
      })
      setup.fake.follow(BOT.id, root.id)
      setup.fake.clock.advance(2_000)
      const reply = setup.fake.addPost({
        channel_id: TOWN.id,
        user_id: BOB.id,
        message: "a plain reply",
        root_id: root.id,
      })
      const mention = setup.fake.addPost({
        channel_id: TOWN.id,
        user_id: BOB.id,
        message: "hey @bot",
        root_id: root.id,
      })
      const polled = await poll(setup, first.cursor)
      expect(polled.events).toEqual([
        {
          key: `mattermost:${reply.id}`,
          kind: MATTERMOST_THREAD_REPLY,
          occurredAt: reply.create_at,
          summary: "Reply in thread in #town-square (Team One) by @bob: a plain reply",
          ref: { post_id: reply.id, channel_id: TOWN.id, root_id: root.id },
        },
        {
          key: `mattermost:${mention.id}`,
          kind: MATTERMOST_MENTION,
          occurredAt: mention.create_at,
          summary: "Mention in #town-square (Team One) by @bob: hey @bot",
          ref: { post_id: mention.id, channel_id: TOWN.id, root_id: root.id },
        },
      ])
    }
  })

  it("matches mention keys and first names but ignores code, link destinations and wrong case", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const first = await poll(setup)
    const bot = setup.fake.users.get(BOT.id)
    if (bot === undefined) throw new Error("no fake bot")
    bot.first_name = "Botty"
    bot.notify_props.first_name = "true"
    bot.notify_props.mention_keys = "alice"
    setup.fake.clock.advance(2_000)
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "ALICE hello",
    })
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "Botty hello",
    })
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "botty hello",
    })
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "code `@bot`",
    })
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "link [docs](https://example.com/@bot)",
    })
    const polled = await poll(setup, first.cursor)
    expect(polled.events.map((event) => event.summary)).toEqual([
      "Mention in #town-square (Team One) by @ann: ALICE hello",
      "Mention in #town-square (Team One) by @ann: Botty hello",
    ])
  })

  it("does not count channel mentions when the account turned them off", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const first = await poll(setup)
    const bot = setup.fake.users.get(BOT.id)
    if (bot === undefined) throw new Error("no fake bot")
    bot.notify_props.channel = "false"
    setup.fake.clock.advance(2_000)
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "hello @channel",
    })
    const polled = await poll(setup, first.cursor)
    expect(polled.events).toEqual([])
    expect(cursorOf(polled.cursor).channels[TOWN.id]).toBe(setup.fake.clock.now())
  })

  it("includes own messages with own true and ignores system posts", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.clock.advance(2_000)
    const own = setup.fake.addPost({
      channel_id: DIRECT.id,
      user_id: BOT.id,
      message: "my own message",
    })
    const system = setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "hello @bot",
      type: "system_join_channel",
    })
    const polled = await poll(setup, first.cursor)
    expect(polled.events).toEqual([
      {
        key: `mattermost:${own.id}`,
        kind: MATTERMOST_DM,
        occurredAt: own.create_at,
        summary: "Direct message from @bot: my own message",
        ref: { post_id: own.id, channel_id: DIRECT.id, root_id: null },
        own: true,
      },
    ])
    expect(cursorOf(polled.cursor).channels[TOWN.id]).toBe(system.create_at)
  })

  it("skips a followed thread it cannot read and reports a gap", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.clock.advance(2_000)
    const root = setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "thread root",
    })
    setup.fake.follow(BOT.id, root.id)
    setup.fake.clock.advance(2_000)
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: BOB.id,
      message: "a reply",
      root_id: root.id,
    })
    setup.fake.fail(
      `/api/v4/posts/${root.id}/thread`,
      { status: 404, id: "app.post.get.app_error", message: "Post not found." },
      "GET",
    )
    const polled = await poll(setup, first.cursor)
    expect(polled.events).toEqual([])
    expect(polled.gap).toContain("followed thread could not be read")
  })

  it("fails the poll when Mattermost does not send a Date header", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.fail("/api/v4/users/me", {
      status: 200,
      body: JSON.stringify({
        id: BOT.id,
        username: "bot",
        first_name: "Bot",
        notify_props: { channel: "true", mention_keys: "", first_name: "false" },
      }),
      noDate: true,
    })
    await expect(poll(setup, first.cursor)).rejects.toThrow(/Date header/)
  })

  it("fails the poll on 500 and marks the account for a new token on 401", async () => {
    const serverError = await mattermostSetup()
    await serverError.ready()
    const first = await poll(serverError)
    serverError.fake.fail("/api/v4/users/me", {
      status: 500,
      id: "api.context.internal_error.app_error",
      message: "Internal server error.",
    })
    await expect(poll(serverError, first.cursor)).rejects.toThrow(/Internal server error/)
    const unauthorized = await mattermostSetup()
    await unauthorized.ready()
    const start = await poll(unauthorized)
    unauthorized.fake.fail("/api/v4/users/me", {
      status: 401,
      id: "api.context.session_expired.app_error",
      message: "Invalid or expired session.",
    })
    await expect(poll(unauthorized, start.cursor)).rejects.toThrow(/did not accept the token/)
    expect(unauthorized.connectionStore.list()[0]?.status).toBe("needs-reauth")
  })

  it("reports a gap and advances the channel cursor when 1000 posts are returned", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const first = await poll(setup)
    setup.fake.clock.advance(2_000)
    setup.fake.clock.advance(1)
    let last = setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "bulk",
    })
    for (let index = 1; index < 1_000; index += 1) {
      setup.fake.clock.advance(1)
      last = setup.fake.addPost({
        channel_id: TOWN.id,
        user_id: ANN.id,
        message: "bulk",
      })
    }
    const polled = await poll(setup, first.cursor)
    expect(polled.events).toEqual([])
    expect(polled.gap).toContain("1000")
    expect(cursorOf(polled.cursor).channels[TOWN.id]).toBe(last.create_at)
  })
})
