import { describe, expect, it } from "vitest"
import { ANN, BOB, BOT } from "./support/fake-matrix"
import { matrixSetup } from "./support/setup"

const ROOM_MESSAGE = "matrix.message.room"

const withoutRoomMessages = <E extends { readonly kind: string }>(events: readonly E[]) =>
  events.filter((event) => event.kind !== ROOM_MESSAGE)

async function source(setup: Awaited<ReturnType<typeof matrixSetup>>) {
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const opened = await setup.open(record, new AbortController().signal)
  return { connection: opened.connection, release: opened.release }
}

async function poll(
  setup: Awaited<ReturnType<typeof matrixSetup>>,
  cursor: Parameters<NonNullable<typeof setup.connector.events>["poll"]>[1],
) {
  const events = setup.connector.events
  if (events === undefined) throw new Error("no events")
  const opened = await source(setup)
  try {
    return await events.poll(
      {
        connection: opened.connection as never,
        signal: new AbortController().signal,
        settings: {},
      },
      cursor,
    )
  } finally {
    await opened.release()
  }
}

async function world() {
  const setup = await matrixSetup()
  await setup.ready()
  const team = setup.fake.addRoom({ name: "Team" })
  setup.fake.join(team.id, ANN.id)
  const dm = setup.fake.addRoom({ name: "DM" })
  setup.fake.join(dm.id, ANN.id)
  const dmRoot = setup.fake.addMessage(dm.id, ANN.id, "dm root")
  const secret = setup.fake.addRoom({ name: "Secret", encrypted: true })
  setup.fake.join(secret.id, ANN.id)
  return { setup, team, dm, dmRoot, secret }
}

describe("polling Matrix events", () => {
  it("records a first cursor with no events, then finds mentions, direct messages, own messages and invites", async () => {
    const { setup, team, dm, dmRoot, secret } = await world()
    const seed = await poll(setup, undefined)
    expect(seed.events).toEqual([])
    expect(seed.cursor).toMatchObject({
      joined: [dm.id, secret.id, team.id].sort(),
      names: { [dm.id]: "DM", [secret.id]: "Secret", [team.id]: "Team" },
      direct: [],
      encrypted: [secret.id],
      threads: {},
    })
    const since = (seed.cursor as { readonly since: string }).since
    setup.fake.setAccountData(BOT.id, "m.direct", { [ANN.id]: [dm.id] })
    const mention = setup.fake.addMessage(team.id, ANN.id, "hello @bot", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    const plain = setup.fake.addMessage(team.id, ANN.id, "nothing for you")
    const secretMention = setup.fake.addMessage(secret.id, ANN.id, "secret hello", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    const directMessage = setup.fake.addMessage(dm.id, ANN.id, "a direct message")
    const own = setup.fake.addMessage(dm.id, BOT.id, "my direct message")
    const threadMention = setup.fake.threadReply(dm.id, ANN.id, dmRoot.event_id, "you there", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    const invited = setup.fake.addRoom({
      name: "Invited",
      creator: ANN.id,
      invites: [{ userId: BOT.id, sender: ANN.id, isDirect: true }],
    })
    setup.setNow(1_700_000_000_123)
    const polled = await poll(setup, seed.cursor)
    expect(polled.events.map((event) => event.kind).sort()).toEqual(
      [
        "matrix.message.mention",
        "matrix.message.mention",
        "matrix.message.direct",
        "matrix.message.direct",
        "matrix.message.room",
        "matrix.room.invite",
      ].sort(),
    )
    const mentionEvent = polled.events.find(
      (event) => event.key === `matrix:${team.id}:${mention.event_id}`,
    )
    expect(mentionEvent).toMatchObject({
      kind: "matrix.message.mention",
      occurredAt: mention.origin_server_ts,
      ref: {
        room_id: team.id,
        event_id: mention.event_id,
        sender: ANN.id,
        direct: false,
        mentioned: true,
      },
    })
    expect(mentionEvent).not.toHaveProperty("own")
    expect(
      polled.events.find(
        (event) => event.ref && (event.ref as { event_id?: string }).event_id === plain.event_id,
      ),
    ).toMatchObject({
      kind: ROOM_MESSAGE,
      summary: `Message from ${ANN.id} in Team: nothing for you`,
      ref: { room_id: team.id, direct: false, mentioned: false },
    })
    expect(
      polled.events.find((event) => event.key === `matrix:${secret.id}:${secretMention.event_id}`),
    ).toBeUndefined()
    expect(
      polled.events.find((event) => event.key === `matrix:${dm.id}:${directMessage.event_id}`),
    ).toMatchObject({
      kind: "matrix.message.direct",
      ref: { room_id: dm.id, direct: true, mentioned: false },
    })
    expect(
      polled.events.find((event) => event.key === `matrix:${dm.id}:${own.event_id}`),
    ).toMatchObject({
      kind: "matrix.message.direct",
      own: true,
      ref: { room_id: dm.id, direct: true },
    })
    expect(
      polled.events.find((event) => event.key === `matrix:${dm.id}:${threadMention.event_id}`),
    ).toMatchObject({
      kind: "matrix.message.mention",
      ref: {
        room_id: dm.id,
        direct: true,
        mentioned: true,
        thread_root_id: dmRoot.event_id,
      },
    })
    const inviteEvent = polled.events.find(
      (event) => event.key === `matrix:invite:${invited.id}:${since}`,
    )
    expect(inviteEvent).toMatchObject({
      kind: "matrix.room.invite",
      occurredAt: 1_700_000_000_123,
      ref: { room_id: invited.id, sender: ANN.id, is_direct: true },
    })
    expect(inviteEvent).not.toHaveProperty("own")
    expect(polled.cursor).toMatchObject({
      direct: [dm.id],
      joined: [dm.id, secret.id, team.id].sort(),
      names: { [dm.id]: "DM", [secret.id]: "Secret", [team.id]: "Team" },
      encrypted: [secret.id],
    })
    expect(
      (polled.cursor as { readonly threads: Record<string, boolean> }).threads[dmRoot.event_id],
    ).toBe(true)
    const again = await poll(setup, polled.cursor)
    expect(again.events).toEqual([])
  })

  it("does not make events from the history of a room joined for the first time", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const seed = await poll(setup, undefined)
    const room = setup.fake.addRoom({ name: "New", creator: ANN.id })
    setup.fake.addMessage(room.id, ANN.id, "before you came", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    setup.fake.join(room.id, BOT.id)
    const joined = await poll(setup, seed.cursor)
    expect(joined.events).toEqual([])
    expect(joined.cursor).toMatchObject({
      joined: [room.id],
      names: { [room.id]: "New" },
    })
    const mention = setup.fake.addMessage(room.id, ANN.id, "after you came", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    const polled = await poll(setup, joined.cursor)
    expect(polled.events).toHaveLength(1)
    expect(polled.events[0]).toMatchObject({
      kind: "matrix.message.mention",
      key: `matrix:${room.id}:${mention.event_id}`,
    })
  })

  it("reports a thread reply only when the account took part in the thread or was mentioned there", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team" })
    setup.fake.join(room.id, ANN.id)
    const mentionedRoot = setup.fake.addMessage(room.id, ANN.id, "mentioned thread")
    setup.fake.threadReply(room.id, BOB.id, mentionedRoot.event_id, "old mention", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    const otherRoot = setup.fake.addMessage(room.id, ANN.id, "other thread")
    setup.fake.threadReply(room.id, BOB.id, otherRoot.event_id, "old reply")
    const seed = await poll(setup, undefined)
    expect(seed.events).toEqual([])
    const later = setup.fake.threadReply(room.id, ANN.id, mentionedRoot.event_id, "later")
    const otherLater = setup.fake.threadReply(room.id, ANN.id, otherRoot.event_id, "later")
    const first = await poll(setup, seed.cursor)
    expect(withoutRoomMessages(first.events)).toHaveLength(1)
    expect(withoutRoomMessages(first.events)[0]).toMatchObject({
      kind: "matrix.message.thread_reply",
      key: `matrix:${room.id}:${later.event_id}`,
      ref: {
        room_id: room.id,
        thread_root_id: mentionedRoot.event_id,
        direct: false,
        mentioned: false,
      },
    })
    expect(
      first.events.find((event) => event.key === `matrix:${room.id}:${otherLater.event_id}`),
    ).toMatchObject({ kind: ROOM_MESSAGE, ref: { thread_root_id: otherRoot.event_id } })
    const own = setup.fake.threadReply(room.id, BOT.id, otherRoot.event_id, "my reply")
    const second = await poll(setup, first.cursor)
    expect(second.events).toHaveLength(1)
    expect(second.events[0]).toMatchObject({
      kind: "matrix.message.thread_reply",
      own: true,
      key: `matrix:${room.id}:${own.event_id}`,
    })
    const after = setup.fake.threadReply(room.id, ANN.id, otherRoot.event_id, "after")
    const third = await poll(setup, second.cursor)
    expect(third.events).toHaveLength(1)
    expect(third.events[0]).toMatchObject({
      kind: "matrix.message.thread_reply",
      key: `matrix:${room.id}:${after.event_id}`,
    })
  })

  it("does not make events from edits, reactions or encrypted rooms", async () => {
    const { setup, team, secret } = await world()
    const seed = await poll(setup, undefined)
    const root = setup.fake.addMessage(team.id, ANN.id, "root")
    setup.fake.editMessage(team.id, ANN.id, root.event_id, "edited")
    setup.fake.react(team.id, ANN.id, root.event_id, "👍")
    setup.fake.addMessage(secret.id, ANN.id, "secret hello", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    const polled = await poll(setup, seed.cursor)
    expect(polled.events.map((event) => event.key)).toEqual([`matrix:${team.id}:${root.event_id}`])
  })

  it("reports a gap when a room returns more than 100 new messages", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team" })
    setup.fake.join(room.id, ANN.id)
    const seed = await poll(setup, undefined)
    for (let index = 0; index < 100; index += 1) {
      setup.fake.addMessage(room.id, ANN.id, `message ${index}`)
    }
    const mention = setup.fake.addMessage(room.id, ANN.id, "the last one", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    const polled = await poll(setup, seed.cursor)
    expect(polled.gap).toContain("more than 100 new messages")
    expect(polled.events.map((event) => event.key)).toContain(
      `matrix:${room.id}:${mention.event_id}`,
    )
  })

  it("reads the room state again when the cursor is broken, with a gap", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team" })
    setup.fake.join(room.id, ANN.id)
    const seed = await poll(setup, undefined)
    setup.fake.addMessage(room.id, ANN.id, "while the cursor was broken", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    const polled = await poll(setup, { since: "x" } as never)
    expect(polled.events).toEqual([])
    expect(polled.gap).toContain("saved sync position was not valid")
    expect(polled.cursor).toMatchObject({ joined: [room.id], names: { [room.id]: "Team" } })
    expect((polled.cursor as { readonly since: string }).since).not.toBe(
      (seed.cursor as { readonly since: string }).since,
    )
  })

  it("reads the room state again once when the homeserver rejects the last sync position", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team" })
    setup.fake.join(room.id, ANN.id)
    const seed = await poll(setup, undefined)
    setup.fake.addMessage(room.id, ANN.id, "while the cursor was bad", {
      "m.mentions": { user_ids: [BOT.id] },
    })
    setup.fake.failNext("GET", "/_matrix/client/v3/sync", {
      status: 400,
      body: { errcode: "M_INVALID_PARAM", error: "bad since" },
    })
    const polled = await poll(setup, seed.cursor)
    expect(polled.events).toEqual([])
    expect(polled.gap).toContain("did not accept the last sync position")
    const syncs = setup.fake.calls("/_matrix/client/v3/sync")
    expect(syncs).toHaveLength(3)
    expect(syncs[0]?.query.since).toBeUndefined()
    expect(syncs[1]?.query.since).toBe((seed.cursor as { readonly since: string }).since)
    expect(syncs[2]?.query.since).toBeUndefined()
  })

  it("updates and removes room names and clears the tables when the account leaves", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team", encrypted: true })
    setup.fake.join(room.id, ANN.id)
    setup.fake.setAccountData(BOT.id, "m.direct", { [ANN.id]: [room.id] })
    const seed = await poll(setup, undefined)
    setup.fake.setName(room.id, "Renamed")
    const renamed = await poll(setup, seed.cursor)
    expect(renamed.cursor).toMatchObject({ names: { [room.id]: "Renamed" } })
    expect(renamed.events).toEqual([])
    setup.fake.setName(room.id, "")
    const emptied = await poll(setup, renamed.cursor)
    expect(emptied.cursor).toMatchObject({ names: {} })
    setup.fake.leave(room.id, BOT.id)
    const left = await poll(setup, emptied.cursor)
    expect(left.cursor).toMatchObject({
      joined: [],
      names: {},
      direct: [],
      encrypted: [],
    })
  })
})
