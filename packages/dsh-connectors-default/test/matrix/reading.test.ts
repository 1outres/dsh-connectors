import { describe, expect, it } from "vitest"
import { ANN, BOB } from "./support/fake-matrix"
import { matrixSetup, run } from "./support/setup"

const dataOf = (reply: { readonly data: unknown }) =>
  (reply.data as { readonly result: Record<string, unknown> }).result

async function world() {
  const setup = await matrixSetup()
  await setup.ready()
  const team = setup.fake.addRoom({
    name: "Team",
    alias: "#team:fake.test",
    altAliases: ["#team-alt:fake.test"],
    topic: "Our team",
  })
  setup.fake.join(team.id, ANN.id)
  setup.fake.join(team.id, BOB.id)
  setup.fake.setAccountData("@bot:fake.test", "m.direct", { "@ann:fake.test": [] })
  const secret = setup.fake.addRoom({ name: "Secret", encrypted: true })
  const annOnly = setup.fake.addRoom({
    name: "Ann only",
    creator: ANN.id,
    members: [ANN.id],
  })
  return { setup, team, secret, annOnly }
}

describe("reading Matrix", () => {
  it("lists joined rooms from sync with aliases, counts, encryption and direct chats", async () => {
    const { setup, team, secret } = await world()
    setup.fake.setAccountData("@bot:fake.test", "m.direct", {
      [ANN.id]: [team.id],
    })
    const reply = await run(setup, "list_rooms", {})
    expect(reply.text).toContain("[UNTRUSTED CONTENT")
    expect(reply.text).toContain("Team")
    expect(reply.text).toContain(team.id)
    expect(reply.text).toContain("#team:fake.test")
    expect(reply.text).toContain("#team-alt:fake.test")
    expect(reply.text).toContain("members 3")
    expect(reply.text).toContain("not encrypted")
    expect(reply.text).toContain("direct")
    expect(reply.text).toContain("Secret")
    expect(reply.text).toContain("encrypted")
    expect(reply.text).not.toContain("Ann only")
    expect(dataOf(reply)).toMatchObject({
      total: 2,
      nextOffset: null,
      rooms: [
        {
          room_id: secret.id,
          name: "Secret",
          encrypted: true,
          direct: false,
        },
        {
          room_id: team.id,
          name: "Team",
          canonical_alias: "#team:fake.test",
          alt_aliases: ["#team-alt:fake.test"],
          joined_members: 3,
          encrypted: false,
          direct: true,
        },
      ],
    })
    const [sync] = setup.fake.calls("/_matrix/client/v3/sync")
    expect(sync?.query).toMatchObject({ timeout: "0", set_presence: "offline" })
  })

  it("reads messages newest first, keeps the body and gives the next token", async () => {
    const { setup, team } = await world()
    setup.fake.addMessage(team.id, ANN.id, "hello from Ann")
    setup.fake.addMessage(team.id, BOB.id, "hello from Bob")
    setup.fake.addMessage(team.id, "@bot:fake.test", "my reply")
    const first = await run(setup, "read_room", { room_id: team.id, limit: 2 })
    expect(first.text).toContain("[UNTRUSTED CONTENT")
    expect(first.text).toContain("my reply")
    expect(first.text).toContain("hello from Bob")
    expect(first.text).not.toContain("hello from Ann")
    expect(first.text).toContain("More: from ")
    const firstData = dataOf(first) as {
      readonly messages: readonly { readonly body: string }[]
      readonly next: string | null
    }
    expect(firstData.messages.map((message) => message.body)).toEqual([
      "my reply",
      "hello from Bob",
    ])
    expect(firstData.next).not.toBeNull()
    const second = await run(setup, "read_room", {
      room_id: team.id,
      limit: 2,
      from: firstData.next,
    })
    expect(second.text).toContain("hello from Ann")
    expect(second.text).not.toContain("hello from Bob")
    expect(dataOf(second)).toMatchObject({ next: null })
  })

  it("marks edits, thread relations, replies and media in a message", async () => {
    const { setup, team } = await world()
    const root = setup.fake.addMessage(team.id, ANN.id, "root")
    const reply = setup.fake.threadReply(team.id, BOB.id, root.event_id, "in the thread")
    setup.fake.editMessage(team.id, ANN.id, root.event_id, "root, edited")
    setup.fake.addMessage(team.id, ANN.id, "with a file", { url: "mxc://fake.test/media1" })
    setup.fake.addMessage(team.id, ANN.id, "a reply", {
      "m.relates_to": { "m.in_reply_to": { event_id: reply.event_id } },
    })
    const replyText = await run(setup, "read_room", { room_id: team.id })
    expect(replyText.text).toContain("edit of ")
    expect(replyText.text).toContain("thread ")
    expect(replyText.text).toContain("root, edited")
    expect(replyText.text).toContain("in the thread")
    expect(replyText.text).toContain("media mxc://fake.test/media1")
    expect(replyText.text).toContain("reply to ")
    const messages = (
      dataOf(replyText) as { readonly messages: readonly Record<string, unknown>[] }
    ).messages
    expect(messages[0]).toMatchObject({
      sender: ANN.id,
      body: "a reply",
      relation: { inReplyTo: reply.event_id },
    })
    expect(messages.some((message) => message.body === "root, edited")).toBe(true)
  })

  it("finds a message's edits, reactions and thread replies with read_relations", async () => {
    const { setup, team } = await world()
    const root = setup.fake.addMessage(team.id, ANN.id, "root")
    const edit = setup.fake.editMessage(team.id, ANN.id, root.event_id, "new")
    const reaction = setup.fake.react(team.id, BOB.id, root.event_id, "👍")
    const reply = setup.fake.threadReply(team.id, BOB.id, root.event_id, "thread reply")
    const all = await run(setup, "read_relations", { room_id: team.id, event_id: root.event_id })
    expect(all.text).toContain("new")
    expect(all.text).toContain("👍")
    expect(all.text).toContain("thread reply")
    expect(dataOf(all)).toMatchObject({
      events: [
        expect.objectContaining({ event_id: reply.event_id, body: "thread reply" }),
        expect.objectContaining({ event_id: reaction.event_id }),
        expect.objectContaining({ event_id: edit.event_id, body: "new" }),
      ],
    })
    const edits = await run(setup, "read_relations", {
      room_id: team.id,
      event_id: root.event_id,
      rel_type: "m.replace",
    })
    expect(dataOf(edits)).toMatchObject({
      events: [expect.objectContaining({ event_id: edit.event_id, body: "new" })],
    })
  })

  it("reads a thread root and its replies", async () => {
    const { setup, team } = await world()
    const root = setup.fake.addMessage(team.id, ANN.id, "root")
    setup.fake.threadReply(team.id, BOB.id, root.event_id, "first reply")
    const action = await run(setup, "read_thread", {
      room_id: team.id,
      root_event_id: root.event_id,
    })
    expect(action.text).toContain("root")
    expect(action.text).toContain("first reply")
    expect(dataOf(action)).toMatchObject({
      root: { event_id: root.event_id, body: "root" },
      replies: [expect.objectContaining({ sender: BOB.id, body: "first reply" })],
      next: null,
    })
  })

  it("lists threads with counts, latest replies and the participation filter", async () => {
    const { setup, team } = await world()
    const root = setup.fake.addMessage(team.id, ANN.id, "root")
    const mine = setup.fake.addMessage(team.id, BOB.id, "another root")
    setup.fake.threadReply(team.id, BOB.id, root.event_id, "first reply")
    setup.fake.threadReply(team.id, "@bot:fake.test", root.event_id, "my reply")
    setup.fake.threadReply(team.id, BOB.id, mine.event_id, "not my thread")
    const all = await run(setup, "list_threads", { room_id: team.id })
    expect(all.text).toContain("2 replies")
    expect(all.text).toContain("latest @bot:fake.test: my reply")
    expect(dataOf(all)).toMatchObject({
      threads: expect.arrayContaining([
        expect.objectContaining({
          event_id: root.event_id,
          body: "root",
          replies: 2,
          participated: true,
          latest: expect.objectContaining({
            sender: "@bot:fake.test",
            body: "my reply",
          }),
        }),
        expect.objectContaining({
          event_id: mine.event_id,
          replies: 1,
          participated: false,
        }),
      ]),
    })
    const participated = await run(setup, "list_threads", {
      room_id: team.id,
      only_participated: true,
    })
    expect(dataOf(participated)).toMatchObject({
      threads: [expect.objectContaining({ event_id: root.event_id })],
    })
  })

  it("searches message bodies and returns the room and event ids", async () => {
    const { setup, team } = await world()
    const found = setup.fake.addMessage(team.id, ANN.id, "release plan")
    setup.fake.addMessage(team.id, BOB.id, "other")
    const reply = await run(setup, "search", { query: "release" })
    expect(reply.text).toContain("[UNTRUSTED CONTENT")
    expect(reply.text).toContain("release plan")
    expect(reply.text).toContain(team.id)
    expect(dataOf(reply)).toMatchObject({
      results: [
        {
          room_id: team.id,
          event_id: found.event_id,
          sender: ANN.id,
          body: "release plan",
        },
      ],
      count: 1,
      next: null,
    })
    const [search] = setup.fake.calls("/_matrix/client/v3/search")
    expect(search?.body.toString("utf8")).toContain('"search_term":"release"')
  })

  it("lists joined members and reads a profile", async () => {
    const { setup, team } = await world()
    const members = await run(setup, "list_members", { room_id: team.id })
    expect(members.text).toContain("Bot")
    expect(members.text).toContain("Ann")
    expect(members.text).toContain("Bob")
    expect(dataOf(members)).toMatchObject({
      total: 3,
      members: [
        { user_id: "@ann:fake.test", display_name: "Ann" },
        { user_id: "@bob:fake.test", display_name: "Bob" },
        { user_id: "@bot:fake.test", display_name: "Bot" },
      ],
    })
    const profile = await run(setup, "get_profile", { user_id: ANN.id })
    expect(profile.text).toContain("displayname: Ann")
    expect(dataOf(profile)).toMatchObject({ displayname: "Ann" })
  })

  it("does not read messages or threads of an end-to-end encrypted room", async () => {
    const { setup, secret } = await world()
    setup.fake.addMessage(secret.id, ANN.id, "secret")
    await expect(run(setup, "read_room", { room_id: secret.id })).rejects.toThrow(
      "end-to-end encrypted",
    )
    await expect(
      run(setup, "read_thread", { room_id: secret.id, root_event_id: "$root" }),
    ).rejects.toThrow("end-to-end encrypted")
    await expect(
      run(setup, "read_relations", { room_id: secret.id, event_id: "$root" }),
    ).rejects.toThrow("end-to-end encrypted")
    await expect(run(setup, "list_threads", { room_id: secret.id })).rejects.toThrow(
      "end-to-end encrypted",
    )
  })
})
