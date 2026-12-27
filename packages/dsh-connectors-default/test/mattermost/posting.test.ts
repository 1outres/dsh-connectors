import { describe, expect, it } from "vitest"
import { ANN, BOT, RANDOM, TOWN } from "../fakes/fake-mattermost/index.js"
import {
  actionResult,
  approve,
  ask,
  failureOf,
  fieldsOf,
  mattermostSetup,
  run,
} from "./support/setup"

const time = 1_700_000_000_000

function postOf(setup: Awaited<ReturnType<typeof mattermostSetup>>, id: string) {
  const post = setup.fake.posts.get(id)
  if (post === undefined) throw new Error(`no fake post ${id}`)
  return post
}

function seedPost(
  setup: Awaited<ReturnType<typeof mattermostSetup>>,
  overrides: {
    readonly id?: string
    readonly user_id?: string
    readonly message?: string
    readonly channel_id?: string
    readonly root_id?: string
    readonly create_at?: number
  } = {},
) {
  return setup.fake.addPost({
    id: overrides.id ?? "post-own",
    channel_id: overrides.channel_id ?? TOWN.id,
    user_id: overrides.user_id ?? BOT.id,
    message: overrides.message ?? "old text",
    ...(overrides.root_id === undefined ? {} : { root_id: overrides.root_id }),
    create_at: overrides.create_at ?? 1_000,
  })
}

describe("Mattermost posting tools", () => {
  it("posts a message after approval, with the full text and a channel mention warning", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const action = await ask(setup, "mattermost_post_message", {
      channel_id: TOWN.id,
      message: "hello @channel",
    })
    expect(action.preview.title).toBe("Post to Mattermost?")
    const fields = fieldsOf(action)
    expect(fields.Channel).toContain("#town-square")
    expect(fields["Everyone mention"]).toContain("@channel")
    expect(action.preview.body).toBe("hello @channel")
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(actionResult(done).text).toContain("Posted in #town-square")
    const post = [...setup.fake.posts.values()].find((entry) => entry.user_id === BOT.id)
    expect(post?.message).toBe("hello @channel")
    expect(actionResult(done).data).toMatchObject({
      post: { author: "bot", message: "hello @channel", channelId: TOWN.id },
    })
  })

  it("does not warn about channel mentions when the account turned them off", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const bot = setup.fake.users.get(BOT.id)
    if (bot === undefined) throw new Error("no fake bot")
    bot.notify_props.channel = "false"
    const action = await ask(setup, "mattermost_post_message", {
      channel_id: TOWN.id,
      message: "hello @channel",
    })
    expect(fieldsOf(action)["Everyone mention"]).toBeUndefined()
    await approve(setup, action.id)
  })

  it("replies to the thread root when root_id is a reply", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const root = seedPost(setup, { id: "post-root", user_id: ANN.id, message: "root" })
    const first = setup.fake.addPost({
      id: "post-first",
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "first",
      root_id: root.id,
      create_at: 2_000,
    })
    const action = await ask(setup, "mattermost_post_message", {
      channel_id: TOWN.id,
      message: "reply",
      root_id: first.id,
    })
    expect(fieldsOf(action)["Reply to"]).toContain(`#${root.id}`)
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    const post = [...setup.fake.posts.values()].find((entry) => entry.message === "reply")
    expect(post?.root_id).toBe(root.id)
  })

  it("allows an empty message only with files", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    await expect(
      run(setup, "mattermost_post_message", { channel_id: TOWN.id, message: "  " }),
    ).rejects.toThrow(/message must not be empty without files/)
    await expect(
      run(setup, "mattermost_post_message", {
        channel_id: TOWN.id,
        message: "",
        file_ids: Array.from({ length: 11 }, (_value, index) => `file-${index}`),
      }),
    ).rejects.toThrow(/at most 10 files/)
    const file = setup.fake.addFile({
      channel_id: TOWN.id,
      user_id: BOT.id,
      name: "note.txt",
      data: new TextEncoder().encode("hello"),
    })
    const action = await ask(setup, "mattermost_post_message", {
      channel_id: TOWN.id,
      message: "",
      file_ids: [file.id],
    })
    expect(fieldsOf(action).Files).toContain("note.txt")
    expect(action.preview.body).toBeUndefined()
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(actionResult(done).data).toMatchObject({
      post: { message: "", files: [{ name: "note.txt" }] },
    })
  })

  it("refuses a thread root in another channel", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const root = setup.fake.addPost({
      channel_id: RANDOM.id,
      user_id: ANN.id,
      message: "elsewhere",
    })
    await expect(
      run(setup, "mattermost_post_message", {
        channel_id: TOWN.id,
        message: "hello",
        root_id: root.id,
      }),
    ).rejects.toThrow(/root post is in another channel/)
  })

  it("fails the post when the thread root disappears before approval", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const root = seedPost(setup, { id: "post-root", user_id: ANN.id, message: "root" })
    const action = await ask(setup, "mattermost_post_message", {
      channel_id: TOWN.id,
      message: "reply",
      root_id: root.id,
    })
    postOf(setup, root.id).delete_at = time
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("thread root is no longer available")
    expect([...setup.fake.posts.values()].some((post) => post.message === "reply")).toBe(false)
  })

  it("edits an own post after approval and shows the new text", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const post = seedPost(setup)
    const action = await ask(setup, "mattermost_edit_post", {
      post_id: post.id,
      message: "new text",
    })
    expect(action.preview.title).toBe("Edit this Mattermost post?")
    expect(fieldsOf(action)).toMatchObject({
      Channel: expect.stringContaining("#town-square"),
      Author: "@bot",
      "Current text": "old text",
    })
    expect(action.preview.body).toBe("new text")
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(setup.fake.posts.get(post.id)?.message).toBe("new text")
    expect(actionResult(done).data).toMatchObject({ post: { message: "new text" } })
  })

  it("refuses to edit or delete another account's post", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const post = seedPost(setup, { user_id: ANN.id })
    await expect(
      run(setup, "mattermost_edit_post", { post_id: post.id, message: "new text" }),
    ).rejects.toThrow(/did not write this post/)
    await expect(run(setup, "mattermost_delete_post", { post_id: post.id })).rejects.toThrow(
      /did not write this post/,
    )
  })

  it("fails an edit when the post changed after approval", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const post = seedPost(setup)
    const action = await ask(setup, "mattermost_edit_post", {
      post_id: post.id,
      message: "new text",
    })
    postOf(setup, post.id).update_at = post.update_at + 1
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("post changed")
    expect(setup.fake.posts.get(post.id)?.message).toBe("old text")
  })

  it("deletes an own post after approval and says what deleting does", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const post = seedPost(setup)
    const action = await ask(setup, "mattermost_delete_post", { post_id: post.id })
    expect(action.preview.title).toBe("Delete this Mattermost post?")
    expect(fieldsOf(action)["After deleting"]).toContain("no longer see")
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(setup.fake.posts.get(post.id)?.delete_at).toBeGreaterThan(0)
    expect(actionResult(done).text).toContain(`Deleted post ${post.id}`)
  })

  it("adds a reaction and rejects colons in the emoji name", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const post = seedPost(setup, { user_id: ANN.id })
    await expect(
      run(setup, "mattermost_add_reaction", { post_id: post.id, emoji_name: ":smile:" }),
    ).rejects.toThrow(/colon/)
    const action = await ask(setup, "mattermost_add_reaction", {
      post_id: post.id,
      emoji_name: "smile",
    })
    expect(fieldsOf(action).Reaction).toBe(":smile:")
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(
      setup.fake.posts
        .get(post.id)
        ?.metadata.reactions.some(
          (reaction) => reaction.user_id === BOT.id && reaction.emoji_name === "smile",
        ),
    ).toBe(true)
    expect(actionResult(done).data).toEqual({ postId: post.id, emojiName: "smile" })
  })

  it("fails a reaction when the post disappears before approval", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const post = seedPost(setup, { user_id: ANN.id })
    const action = await ask(setup, "mattermost_add_reaction", {
      post_id: post.id,
      emoji_name: "smile",
    })
    postOf(setup, post.id).delete_at = time
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("post is no longer available")
  })
})
