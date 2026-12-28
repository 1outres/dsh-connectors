import { describe, expect, it } from "vitest"
import { ANN, BOT } from "./support/fake-matrix"
import { actionResult, approve, ask, fieldsOf, matrixSetup } from "./support/setup"

const membershipOf = (
  setup: Awaited<ReturnType<typeof matrixSetup>>,
  roomId: string,
  userId: string,
) => {
  const room = setup.fake.rooms.get(roomId)
  return room?.state.get(`m.room.member\u0000${userId}`)?.content.membership
}

describe("joining and leaving Matrix rooms", () => {
  it("reads an invitation by room id, shows its state, joins and adds a direct chat", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({
      name: "Invited",
      encrypted: true,
      creator: ANN.id,
      invites: [{ userId: BOT.id, sender: ANN.id, isDirect: true }],
    })
    const action = await ask(setup, "join_room", { room_id_or_alias: room.id })
    expect(membershipOf(setup, room.id, BOT.id)).toBe("invite")
    expect(action.preview.title).toBe("Join this Matrix room?")
    expect(fieldsOf(action)).toMatchObject({
      Target: room.id,
      Room: "Invited",
      "Invited by": ANN.id,
      "Direct chat": "yes",
      Encrypted: "yes",
      Note: "Messages in an end-to-end encrypted room are not sent as events.",
    })
    expect(setup.fake.calls("/_matrix/client/v3/sync")).toHaveLength(1)
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(membershipOf(setup, room.id, BOT.id)).toBe("join")
    expect(actionResult(done).text).toContain("end-to-end encrypted")
    expect(actionResult(done).data).toMatchObject({
      room_id: room.id,
      name: "Invited",
      encrypted: true,
      direct: true,
    })
    expect(setup.fake.accountDataOf(BOT.id, "m.direct")).toEqual({ [ANN.id]: [room.id] })
  })

  it("joins by alias with one via and does not read the invitation state", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({
      name: "Public",
      alias: "#public:fake.test",
      public: true,
      creator: ANN.id,
    })
    const action = await ask(setup, "join_room", {
      room_id_or_alias: "#public:fake.test",
      via: ["fake.test"],
    })
    expect(setup.fake.calls("/_matrix/client/v3/sync")).toEqual([])
    expect(fieldsOf(action)).toMatchObject({
      Target: "#public:fake.test",
      Via: "fake.test",
    })
    expect(fieldsOf(action)).not.toHaveProperty("Invite")
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(membershipOf(setup, room.id, BOT.id)).toBe("join")
    const join = setup.fake.calls().find((call) => call.path.startsWith("/_matrix/client/v3/join/"))
    expect(join?.query.via).toBe("fake.test")
    expect(actionResult(done).data).toMatchObject({ room_id: room.id })
  })

  it("joins by alias with several via servers in order", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({
      name: "Public",
      alias: "#multi:fake.test",
      public: true,
      creator: ANN.id,
    })
    const action = await ask(setup, "join_room", {
      room_id_or_alias: "#multi:fake.test",
      via: ["fake.test", "other.test"],
    })
    expect(fieldsOf(action)).toMatchObject({ Via: "fake.test, other.test" })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    const join = setup.fake.calls().find((call) => call.path.startsWith("/_matrix/client/v3/join/"))
    expect(join?.query.via).toEqual(["fake.test", "other.test"])
    expect(actionResult(done).data).toMatchObject({ room_id: room.id })
  })

  it("refuses too many or invalid via servers", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    setup.fake.addRoom({
      name: "Public",
      alias: "#public:fake.test",
      public: true,
      creator: ANN.id,
    })
    const many = Array.from({ length: 11 }, (_, index) => `server${index}.test`)
    await expect(
      ask(setup, "join_room", { room_id_or_alias: "#public:fake.test", via: many }),
    ).rejects.toThrow("via")
    await expect(
      ask(setup, "join_room", { room_id_or_alias: "#public:fake.test", via: ["bad/name"] }),
    ).rejects.toThrow("via must be a server name")
    expect(
      setup.fake.calls().filter((call) => call.path.startsWith("/_matrix/client/v3/join/")),
    ).toEqual([])
  })

  it("refuses to join a room the account is already in", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Joined" })
    await expect(ask(setup, "join_room", { room_id_or_alias: room.id })).rejects.toThrow(
      "already in the Matrix room",
    )
  })

  it("leaves a room and removes it from the direct chat list", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Leave me" })
    setup.fake.setAccountData(BOT.id, "m.direct", {
      [ANN.id]: [room.id, "!other:fake.test"],
    })
    const action = await ask(setup, "leave_room", { room_id: room.id })
    expect(action.preview.title).toBe("Leave this Matrix room?")
    expect(fieldsOf(action)).toMatchObject({
      Room: `Leave me (${room.id})`,
      Note: "Messages from this room will no longer be sent as events.",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(membershipOf(setup, room.id, BOT.id)).toBe("leave")
    expect(setup.fake.accountDataOf(BOT.id, "m.direct")).toEqual({
      [ANN.id]: ["!other:fake.test"],
    })
  })

  it("does not overwrite a direct chat list it could not read or whose shape is wrong", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Leave me" })
    setup.fake.setAccountData(BOT.id, "m.direct", { [ANN.id]: "not-an-array" })
    const action = await ask(setup, "leave_room", { room_id: room.id })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(membershipOf(setup, room.id, BOT.id)).toBe("leave")
    expect(actionResult(done).text).toContain("not in the expected shape")
    expect(setup.fake.accountDataOf(BOT.id, "m.direct")).toEqual({
      [ANN.id]: "not-an-array",
    })
  })
})

describe("creating Matrix rooms and direct chats", () => {
  it("creates a public room with invites and notes the homeserver's encryption", async () => {
    const setup = await matrixSetup({ defaultEncryption: true })
    await setup.ready()
    const action = await ask(setup, "create_room", {
      name: "Announcements",
      topic: "News",
      public: true,
      invite: [ANN.id],
    })
    expect(action.preview.title).toBe("Create this Matrix room?")
    expect(fieldsOf(action)).toMatchObject({
      Name: "Announcements",
      Visibility: "public",
      Topic: "News",
      Invite: ANN.id,
    })
    expect(fieldsOf(action).Note).toContain("may encrypt this room by default")
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    const roomId = (actionResult(done).data as { readonly room_id: string }).room_id
    const body = setup.fake.bodyOf("POST", "/_matrix/client/v3/createRoom")
    expect(body).toEqual({
      name: "Announcements",
      topic: "News",
      preset: "public_chat",
      visibility: "public",
      invite: [ANN.id],
    })
    expect(setup.fake.rooms.get(roomId)?.encryption).toBe("m.megolm.v1.aes-sha2")
    expect(actionResult(done).text).toContain("end-to-end encrypted")
    expect(actionResult(done).data).toMatchObject({ encrypted: true })
  })

  it("creates a private direct chat, invites the user and records it in m.direct", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const action = await ask(setup, "create_dm", { user_id: ANN.id })
    expect(action.preview.title).toBe("Create this Matrix direct chat?")
    expect(fieldsOf(action)).toMatchObject({ User: ANN.id })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    const body = setup.fake.bodyOf("POST", "/_matrix/client/v3/createRoom")
    expect(body).toEqual({
      preset: "trusted_private_chat",
      visibility: "private",
      invite: [ANN.id],
      is_direct: true,
    })
    expect(actionResult(done).data).toMatchObject({ user_id: ANN.id, encrypted: false })
    expect(setup.fake.accountDataOf(BOT.id, "m.direct")).toEqual({
      [ANN.id]: [(actionResult(done).data as { readonly room_id: string }).room_id],
    })
  })

  it("still reports a created direct chat when the direct list cannot be read", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const accountDataPath = `/_matrix/client/v3/user/${encodeURIComponent(BOT.id)}/account_data/m.direct`
    setup.fake.failNext("GET", accountDataPath, {
      status: 500,
      body: { errcode: "M_UNKNOWN", error: "The fake server failed." },
    })
    const action = await ask(setup, "create_dm", { user_id: ANN.id })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    expect(actionResult(done).text).toContain("direct chats could not be read")
    expect(actionResult(done).data).toMatchObject({ encrypted: false })
    expect(setup.fake.accountDataOf(BOT.id, "m.direct")).toBeUndefined()
  })
})
