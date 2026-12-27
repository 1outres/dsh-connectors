import { describe, expect, it } from "vitest"
import {
  ANN,
  BOB,
  BOT,
  type FakeChannel,
  RANDOM,
  TEAM,
  TEAM_TWO,
  TOWN,
} from "../fakes/fake-mattermost/index.js"
import { type MattermostSetup, mattermostSetup, outputOf, run } from "./support/setup"

async function tool(
  setup: MattermostSetup,
  name: string,
  args: Record<string, unknown>,
  account?: string,
) {
  return outputOf(await run(setup, name, args, account))
}

interface ChannelData {
  readonly id: string
  readonly name: string
  readonly displayName: string
  readonly type: string
  readonly teamName: string | null
  readonly audience?: readonly { readonly username: string }[]
}

interface ChannelList {
  readonly channels: readonly ChannelData[]
  readonly total: number
  readonly offset?: number
  readonly limit?: number
}

interface PostData {
  readonly id: string
  readonly channelId: string
  readonly rootId: string | null
  readonly author: string
  readonly message: string
  readonly replyCount: number
  readonly files: readonly {
    readonly id: string
    readonly name: string
    readonly size: number
    readonly mimeType: string
  }[]
}

interface ChannelRead {
  readonly channel: ChannelData
  readonly posts: readonly PostData[]
  readonly pagination: {
    readonly before: string | null
    readonly after: string | null
    readonly hasNext: boolean
  }
}

interface ThreadRead {
  readonly root: PostData
  readonly replies: readonly PostData[]
  readonly next: { readonly from_post: string; readonly from_create_at: number } | null
}

function asChannelList(data: unknown): ChannelList {
  return data as ChannelList
}

function asChannelRead(data: unknown): ChannelRead {
  return data as ChannelRead
}

function asThreadRead(data: unknown): ThreadRead {
  return data as ThreadRead
}

async function seedThread(setup: MattermostSetup, channel = TOWN) {
  const root = setup.fake.addPost({
    id: "post-root",
    channel_id: channel.id,
    user_id: ANN.id,
    message: "root text",
    create_at: 1_000,
  })
  const first = setup.fake.addPost({
    id: "post-reply-1",
    channel_id: channel.id,
    user_id: BOB.id,
    message: "first reply",
    root_id: root.id,
    create_at: 2_000,
  })
  const second = setup.fake.addPost({
    id: "post-reply-2",
    channel_id: channel.id,
    user_id: ANN.id,
    message: "second reply",
    root_id: root.id,
    create_at: 3_000,
  })
  const third = setup.fake.addPost({
    id: "post-reply-3",
    channel_id: channel.id,
    user_id: BOB.id,
    message: "third reply",
    root_id: root.id,
    create_at: 4_000,
  })
  return { root, first, second, third }
}

describe("Mattermost reading tools", () => {
  it("lists the teams with their descriptions", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const team = setup.fake.teams.get(TEAM.id)
    if (team === undefined) throw new Error("no fake team")
    team.description = "The main team"
    const { text, data } = await tool(setup, "mattermost_list_teams", {})
    expect(data).toEqual({
      teams: [
        { id: TEAM.id, name: "team1", displayName: "Team One", description: "The main team" },
        { id: TEAM_TWO.id, name: "team2", displayName: "Team Two", description: "" },
      ],
    })
    expect(text).toContain("Team One (team1)")
  })

  it("lists joined channels by last post with team names, and pages locally", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "newer",
      create_at: 3_000,
    })
    setup.fake.addPost({
      channel_id: RANDOM.id,
      user_id: ANN.id,
      message: "older",
      create_at: 2_000,
    })
    const all = asChannelList((await tool(setup, "mattermost_list_channels", { limit: 10 })).data)
    expect(all.total).toBe(5)
    expect(all.channels.slice(0, 2).map((channel) => channel.id)).toEqual([TOWN.id, RANDOM.id])
    expect(all.channels.find((channel) => channel.id === TOWN.id)?.teamName).toBe("Team One")
    expect(all.channels.find((channel) => channel.id === "channel-direct")?.teamName).toBeNull()
    expect(all.channels.find((channel) => channel.id === "channel-team2-general")?.teamName).toBe(
      "Team Two",
    )
    const byTeam = asChannelList(
      (await tool(setup, "mattermost_list_channels", { team_id: TEAM.id, limit: 10 })).data,
    )
    expect(byTeam.total).toBe(2)
    expect(byTeam.channels.map((channel) => channel.id)).toEqual([TOWN.id, RANDOM.id])
    const page = asChannelList(
      (await tool(setup, "mattermost_list_channels", { limit: 2, offset: 1 })).data,
    )
    expect(page.total).toBe(5)
    expect(page.limit).toBe(2)
    expect(page.offset).toBe(1)
    expect(page.channels).toHaveLength(2)
  })

  it("searches public channels of a team", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const found = asChannelList(
      (await tool(setup, "mattermost_search_channels", { team_id: TEAM.id, term: "rand" })).data,
    )
    expect(found.channels.map((channel) => channel.id)).toEqual([RANDOM.id])
    const none = await tool(setup, "mattermost_search_channels", {
      team_id: TEAM.id,
      term: "nothing-like-this",
    })
    expect(none.text).toBe("No Mattermost channels match this search.")
  })

  it("reads a channel oldest first with authors, replies, files and paging", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const root = setup.fake.addPost({
      id: "post-root",
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "root text",
      create_at: 1_000,
    })
    setup.fake.addPost({
      id: "post-reply",
      channel_id: TOWN.id,
      user_id: BOB.id,
      message: "reply text",
      root_id: root.id,
      create_at: 2_000,
    })
    const file = setup.fake.addFile({
      channel_id: TOWN.id,
      user_id: BOT.id,
      name: "note.txt",
      data: new TextEncoder().encode("hello"),
    })
    const withFile = setup.fake.addPost({
      id: "post-file",
      channel_id: TOWN.id,
      user_id: BOT.id,
      message: "see file",
      file_ids: [file.id],
      create_at: 3_000,
    })
    const read = asChannelRead(
      (await tool(setup, "mattermost_read_channel", { channel_id: TOWN.id, limit: 10 })).data,
    )
    expect(read.channel.id).toBe(TOWN.id)
    expect(read.channel.teamName).toBe("Team One")
    expect(read.posts.map((post) => post.id)).toEqual(["post-root", "post-reply", "post-file"])
    expect(read.posts[0]).toMatchObject({ author: "ann", rootId: null, replyCount: 1 })
    expect(read.posts[1]).toMatchObject({ author: "bob", rootId: root.id })
    expect(read.posts[2]?.files[0]).toMatchObject({
      id: file.id,
      name: "note.txt",
      size: 5,
      mimeType: "text/plain",
    })
    expect(read.pagination).toEqual({
      before: "post-root",
      after: withFile.id,
      hasNext: false,
    })
    const before = asChannelRead(
      (
        await tool(setup, "mattermost_read_channel", {
          channel_id: TOWN.id,
          limit: 1,
          before: withFile.id,
        })
      ).data,
    )
    expect(before.posts.map((post) => post.id)).toEqual(["post-reply"])
    await expect(
      run(setup, "mattermost_read_channel", {
        channel_id: TOWN.id,
        before: root.id,
        after: withFile.id,
      }),
    ).rejects.toThrow(/before and after/)
  })

  it("reads a thread with the root and paged replies on 6.1 and 7+", async () => {
    for (const version of [undefined, "6.1.0.1.abc.true"]) {
      const setup = await mattermostSetup(version === undefined ? {} : { version })
      await setup.ready()
      const { root } = await seedThread(setup)
      const firstPage = asThreadRead(
        (
          await tool(setup, "mattermost_read_thread", {
            post_id: root.id,
            limit: 2,
          })
        ).data,
      )
      expect(firstPage.root.id).toBe(root.id)
      expect(firstPage.replies.map((post) => post.id)).toEqual(["post-reply-1"])
      expect(firstPage.next).toEqual({ from_post: "post-reply-1", from_create_at: 2_000 })
      const secondPage = asThreadRead(
        (
          await tool(setup, "mattermost_read_thread", {
            post_id: root.id,
            limit: 2,
            ...(firstPage.next ?? {}),
          })
        ).data,
      )
      expect(secondPage.root.id).toBe(root.id)
      expect(secondPage.replies.map((post) => post.id)).toEqual(["post-reply-2", "post-reply-3"])
      expect(secondPage.next).toBeNull()
    }
  })

  it("reads a thread from a reply and rejects a lone from_post", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const { root, first } = await seedThread(setup)
    const read = asThreadRead(
      (
        await tool(setup, "mattermost_read_thread", {
          post_id: first.id,
          limit: 10,
        })
      ).data,
    )
    expect(read.root.id).toBe(root.id)
    expect(read.replies.map((post) => post.id)).toEqual([
      "post-reply-1",
      "post-reply-2",
      "post-reply-3",
    ])
    await expect(
      run(setup, "mattermost_read_thread", { post_id: root.id, from_post: first.id }),
    ).rejects.toThrow(/from_create_at/)
  })

  it("searches messages with channel names and author names", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "alpha beta",
      create_at: 1_000,
    })
    setup.fake.addPost({
      channel_id: RANDOM.id,
      user_id: BOB.id,
      message: "alpha gamma",
      create_at: 2_000,
    })
    setup.fake.addPost({
      channel_id: RANDOM.id,
      user_id: BOT.id,
      message: "beta only",
      create_at: 3_000,
    })
    const found = await tool(setup, "mattermost_search_messages", {
      terms: "alpha",
      match: "all",
      limit: 10,
    })
    const data = found.data as unknown as {
      readonly posts: readonly (PostData & { readonly channelLabel: string })[]
      readonly hasNext: boolean
    }
    expect(data.posts.map((post) => post.id)).toEqual(["post-2", "post-1"])
    expect(data.posts.map((post) => post.author)).toEqual(["bob", "ann"])
    expect(data.posts.map((post) => post.channelLabel)).toEqual([
      "#random (public channel)",
      "#town-square (public channel)",
    ])
    expect(found.text).toContain("#random (public channel)")
    const any = await tool(setup, "mattermost_search_messages", {
      terms: "alpha gamma",
      match: "any",
      limit: 10,
    })
    expect((any.data as { posts: readonly { id: string }[] }).posts).toHaveLength(2)
  })

  it("searches users and narrows them by team", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const byTeam = await tool(setup, "mattermost_search_users", {
      term: "ann",
      team_id: TEAM.id,
    })
    expect(
      (byTeam.data as { users: readonly { id: string }[] }).users.map((user) => user.id),
    ).toEqual([ANN.id])
    const otherTeam = await tool(setup, "mattermost_search_users", {
      term: "ann",
      team_id: TEAM_TWO.id,
    })
    expect((otherTeam.data as { users: unknown[] }).users).toEqual([])
  })

  it("handles a user with no joined channels in the empty list forms", async () => {
    const setup = await mattermostSetup()
    setup.fake.addUser({ id: "user-solo", username: "solo", token: "solo-token" })
    await setup.ready("solo-token")
    setup.fake.setNullLists(true)
    const teams = await tool(setup, "mattermost_list_teams", {}, "solo")
    expect(teams.text).toBe("No Mattermost teams are visible to this account.")
    expect(teams.data).toEqual({ teams: [] })
    for (const mode of ["partial", "not-found", "empty"] as const) {
      setup.fake.setEmptyChannels(mode)
      const { text, data } = await tool(setup, "mattermost_list_channels", {}, "solo")
      expect(text).toBe("No Mattermost channels are visible to this account.")
      expect(data).toEqual({ channels: [], total: 0, offset: 0, limit: 100 })
    }
  })

  it("shows the direct message audience and reads it", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const channels = setup.fake.channels
    const direct: FakeChannel | undefined = channels.get("channel-direct")
    if (direct === undefined) throw new Error("no fake direct channel")
    setup.fake.addPost({
      channel_id: direct.id,
      user_id: ANN.id,
      message: "hello in private",
      create_at: 2_000,
    })
    const read = asChannelRead(
      (await tool(setup, "mattermost_read_channel", { channel_id: direct.id, limit: 10 })).data,
    )
    expect(read.channel).toMatchObject({ type: "D", displayName: "" })
    expect(read.channel).toHaveProperty("audience")
    expect(read.posts.map((post) => post.author)).toEqual(["ann"])
  })
})
