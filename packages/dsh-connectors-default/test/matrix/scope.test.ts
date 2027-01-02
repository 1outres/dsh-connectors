import type {
  ConnectorEvent,
  ConnectorSettingValues,
  SettingPicks,
} from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import type { MatrixEvent } from "../../src/matrix/host/model/event"
import { mediaUrisOf } from "../../src/matrix/host/model/media"
import {
  coversInvite,
  coversNewRooms,
  coversRoom,
  roomScopeOf,
} from "../../src/matrix/host/model/scope"
import {
  DIRECT_SETTING,
  EVERY_MESSAGE,
  INVITES_SETTING,
  MENTIONS,
  ROOMS_SETTING,
  type RoomLevel,
} from "../../src/matrix/host/settings"
import { ANN, BOT } from "./support/fake-matrix"
import {
  actionResult,
  approve,
  ask,
  failureOf,
  type MatrixSetup,
  matrixSetup,
  run,
} from "./support/setup"

const OUTSIDE = "outside the rooms this connector may use"

const picks = (ids: readonly string[], level: RoomLevel = MENTIONS): SettingPicks => ({
  mode: "picked",
  level: MENTIONS,
  picks: ids.map((id) => ({ id, level })),
})

const settings = (
  rooms: string | SettingPicks,
  extra: Partial<Record<"directRooms" | "invites", boolean>> = {},
): ConnectorSettingValues => ({
  rooms: typeof rooms === "object" ? rooms : rooms === "" ? ROOMS_SETTING.default : picks([rooms]),
  directRooms: false,
  invites: false,
  ...extra,
})

const dataOf = (reply: { readonly data: unknown }) =>
  (reply.data as { readonly result: Record<string, unknown> }).result

function rooms(setup: MatrixSetup) {
  const team = setup.fake.addRoom({ name: "Team" })
  const other = setup.fake.addRoom({ name: "Other" })
  const dm = setup.fake.addRoom({ name: "Ann" })
  for (const room of [team, other, dm]) setup.fake.join(room.id, ANN.id)
  setup.fake.setAccountData(BOT.id, "m.direct", { [ANN.id]: [dm.id] })
  return { team, other, dm }
}

async function world(extra: Partial<Record<"directRooms" | "invites", boolean>> = {}) {
  const setup = await matrixSetup()
  const made = rooms(setup)
  await setup.ready(BOT.token, settings(made.team.id, extra))
  return { setup, ...made }
}

describe("the Matrix room scope", () => {
  it("covers everything while no room is named, whatever the switches say", () => {
    for (const value of [settings(""), settings("", { directRooms: true, invites: true })]) {
      const scope = roomScopeOf(value)
      expect(coversRoom(scope, "!a:x", false)).toBe(true)
      expect(coversRoom(scope, "!a:x", true)).toBe(true)
      expect(coversInvite(scope, "!a:x")).toBe(true)
      expect(coversNewRooms(scope)).toBe(true)
    }
  })

  it("covers only the named rooms, and direct chats and invites when their switch is on", () => {
    const named = roomScopeOf(settings(picks(["!a:x", "!b:x", "!c:x"])))
    for (const id of ["!a:x", "!b:x", "!c:x"]) {
      expect(coversRoom(named, id, false), id).toBe(true)
      expect(coversInvite(named, id), id).toBe(true)
    }
    expect(coversRoom(named, "!d:x", false)).toBe(false)
    expect(coversRoom(named, "!d:x", true)).toBe(false)
    expect(coversInvite(named, "!d:x")).toBe(false)
    expect(coversNewRooms(named)).toBe(false)
    const direct = roomScopeOf(settings("!a:x", { directRooms: true }))
    expect(coversRoom(direct, "!d:x", true)).toBe(true)
    expect(coversRoom(direct, "!d:x", false)).toBe(false)
    expect(coversInvite(direct, "!d:x")).toBe(false)
    const invites = roomScopeOf(settings("!a:x", { invites: true }))
    expect(coversInvite(invites, "!d:x")).toBe(true)
    expect(coversNewRooms(invites)).toBe(true)
    expect(coversRoom(invites, "!d:x", false)).toBe(false)
  })

  it("refuses settings that are not in the declared shape", () => {
    expect(() => roomScopeOf({})).toThrow("rooms")
    expect(() => roomScopeOf({ rooms: "!a:x" })).toThrow("rooms")
    expect(() => roomScopeOf({ rooms: picks(["!a:x"]) })).toThrow("directRooms")
  })

  it("covers nothing when rooms are to be picked and none is", () => {
    const scope = roomScopeOf(settings(picks([])))
    expect(coversRoom(scope, "!a:x", false)).toBe(false)
    expect(coversRoom(scope, "!a:x", true)).toBe(false)
    expect(coversInvite(scope, "!a:x")).toBe(false)
    expect(coversNewRooms(scope)).toBe(false)
  })

  it("takes only room ids, and never lets the agent change the scope", () => {
    const pattern = new RegExp(`^(?:${ROOMS_SETTING.idPattern})$`, "u")
    expect(pattern.test("!a:x")).toBe(true)
    expect(pattern.test("!lo_4PFml4wm4UdIBXwIIWB5gmcPyFIuSoJie85NJqAg")).toBe(true)
    expect(pattern.test("#team:x")).toBe(false)
    expect(pattern.test("!a:x,!b:x")).toBe(false)
    expect(ROOMS_SETTING.default.mode).toBe("all")
    for (const field of [ROOMS_SETTING, DIRECT_SETTING, INVITES_SETTING]) {
      expect(field.agent.change, field.key).toBe("never")
    }
  })
})

describe("Matrix events in the room scope", () => {
  const event = (kind: string, ref: Record<string, string | boolean>): ConnectorEvent => ({
    key: "k",
    kind,
    occurredAt: 1,
    summary: "s",
    ref,
  })

  it("passes events of the named rooms, and direct chats and invites by their switch", async () => {
    const setup = await matrixSetup()
    const inScope = setup.connector.events?.inScope
    if (inScope === undefined) throw new Error("the events have no scope")
    const mention = (roomId: string, direct = false) =>
      event("matrix.message.mention", { room_id: roomId, direct })
    const invite = event("matrix.room.invite", { room_id: "!d:x", is_direct: true })
    expect(inScope(mention("!d:x"), settings(""))).toBe(true)
    expect(inScope(mention("!a:x"), settings("!a:x"))).toBe(true)
    expect(inScope(mention("!d:x"), settings("!a:x"))).toBe(false)
    expect(inScope(mention("!d:x", true), settings("!a:x"))).toBe(false)
    expect(inScope(mention("!d:x", true), settings("!a:x", { directRooms: true }))).toBe(true)
    expect(inScope(invite, settings("!a:x", { directRooms: true }))).toBe(false)
    expect(inScope(invite, settings("!a:x", { invites: true }))).toBe(true)
  })
})

describe("every message as an event", () => {
  const message = (roomId: string, kind: string, direct = false): ConnectorEvent => ({
    key: "k",
    kind,
    occurredAt: 1,
    summary: "s",
    ref: { room_id: roomId, direct },
  })

  it("passes other messages by the level of the room, or of all rooms", async () => {
    const setup = await matrixSetup()
    const inScope = setup.connector.events?.inScope
    if (inScope === undefined) throw new Error("the events have no scope")
    const other = (roomId: string) => message(roomId, "matrix.message.room")
    const all = (level: RoomLevel) => settings({ mode: "all", level, picks: [] })
    expect(inScope(other("!a:x"), all(MENTIONS))).toBe(false)
    expect(inScope(other("!a:x"), all(EVERY_MESSAGE))).toBe(true)
    const mixed = settings({
      mode: "picked",
      level: EVERY_MESSAGE,
      picks: [
        { id: "!a:x", level: EVERY_MESSAGE },
        { id: "!b:x", level: MENTIONS },
      ],
    })
    expect(inScope(other("!a:x"), mixed)).toBe(true)
    expect(inScope(other("!b:x"), mixed)).toBe(false)
    expect(inScope(other("!c:x"), mixed)).toBe(false)
    expect(inScope(message("!b:x", "matrix.message.mention"), mixed)).toBe(true)
  })
})

describe("Matrix tools in the room scope", () => {
  it("lists only the rooms in scope", async () => {
    const { setup, team } = await world()
    const reply = await run(setup, "list_rooms", {})
    expect(dataOf(reply)).toMatchObject({ total: 1, rooms: [{ room_id: team.id }] })
    expect(reply.text).not.toContain("Other")
  })

  it("lists direct chats too when they are in scope", async () => {
    const { setup, dm, team } = await world({ directRooms: true })
    const reply = await run(setup, "list_rooms", {})
    expect(dataOf(reply)).toMatchObject({
      total: 2,
      rooms: [{ room_id: dm.id }, { room_id: team.id }],
    })
  })

  it("refuses to read a room out of scope before asking the homeserver about it", async () => {
    const { setup, team, other, dm } = await world()
    const root = setup.fake.addMessage(other.id, ANN.id, "root")
    const calls: [string, Record<string, unknown>][] = [
      ["read_room", {}],
      ["list_threads", {}],
      ["read_thread", { root_event_id: root.event_id }],
      ["read_relations", { event_id: root.event_id }],
      ["list_members", {}],
      ["search", { query: "root" }],
      ["download_media", { event_id: root.event_id, mxc: "mxc://fake.test/a", path: "a" }],
    ]
    for (const [tool, args] of calls) {
      await expect(run(setup, tool, { room_id: other.id, ...args }), tool).rejects.toThrow(OUTSIDE)
    }
    await expect(run(setup, "read_room", { room_id: dm.id })).rejects.toThrow(OUTSIDE)
    const seen = setup.fake.calls().map((call) => decodeURIComponent(call.path))
    expect(seen.some((path) => path.includes(other.id))).toBe(false)
    await expect(run(setup, "read_room", { room_id: team.id })).resolves.toBeDefined()
  })

  it("limits rooms of room version 12, whose ids have no server name", async () => {
    const setup = await matrixSetup()
    const inside = setup.fake.addRoom({ name: "Inside", id: "!insideInsideInside" })
    const outside = setup.fake.addRoom({ name: "Outside", id: "!outsideOutsideOutside" })
    setup.fake.addMessage(inside.id, BOT.id, "an inside hello")
    await setup.ready(BOT.token, settings(inside.id))
    const reply = await run(setup, "read_room", { room_id: inside.id })
    expect(reply.text).toContain("an inside hello")
    await expect(run(setup, "read_room", { room_id: outside.id })).rejects.toThrow(OUTSIDE)
  })

  it("reads a direct chat when direct chats are in scope", async () => {
    const { setup, dm, other } = await world({ directRooms: true })
    setup.fake.addMessage(dm.id, ANN.id, "a direct hello")
    const reply = await run(setup, "read_room", { room_id: dm.id })
    expect(reply.text).toContain("a direct hello")
    await expect(run(setup, "read_room", { room_id: other.id })).rejects.toThrow(OUTSIDE)
  })

  it("searches only the rooms in scope", async () => {
    const narrow = await world()
    for (const room of [narrow.team, narrow.other, narrow.dm]) {
      narrow.setup.fake.addMessage(room.id, ANN.id, "release plan")
    }
    const found = await run(narrow.setup, "search", { query: "release" })
    expect(dataOf(found)).toMatchObject({ count: 1, results: [{ room_id: narrow.team.id }] })
    const wide = await world({ directRooms: true })
    for (const room of [wide.team, wide.other, wide.dm]) {
      wide.setup.fake.addMessage(room.id, ANN.id, "release plan")
    }
    const both = await run(wide.setup, "search", { query: "release" })
    expect(dataOf(both)).toMatchObject({
      count: 2,
      results: [{ room_id: wide.dm.id }, { room_id: wide.team.id }],
    })
  })

  it("does not search at all when no room is in scope", async () => {
    const setup = await matrixSetup()
    await setup.ready(BOT.token, settings(picks([])))
    await expect(run(setup, "search", { query: "plan" })).rejects.toThrow("No Matrix room")
    expect(setup.fake.calls("/_matrix/client/v3/search")).toEqual([])
  })

  it("refuses to change a room out of scope before asking the owner", async () => {
    const { setup, other } = await world()
    const own = setup.fake.addMessage(other.id, BOT.id, "mine")
    setup.environment.files.set("/home/bot/workspace/a.txt", new TextEncoder().encode("a"))
    const target = { room_id: other.id, event_id: own.event_id }
    const calls: [string, Record<string, unknown>][] = [
      ["send_message", { room_id: other.id, text: "hi" }],
      ["edit_message", { ...target, text: "hi" }],
      ["redact_message", target],
      ["react", { ...target, key: "👍" }],
      ["send_media", { room_id: other.id, path: "a.txt" }],
      ["leave_room", { room_id: other.id }],
    ]
    for (const [tool, args] of calls) {
      await expect(ask(setup, tool, args), tool).rejects.toThrow(OUTSIDE)
    }
    expect(setup.ledger.list("b1")).toEqual([])
  })

  it("does not send when the room left the scope while the approval waited", async () => {
    const { setup, team, other } = await world()
    const action = await ask(setup, "send_message", { room_id: team.id, text: "hi" })
    await setup.settings.configure({ kind: "bot", id: "b1" } as never, setup.connector as never, {
      enabled: true,
      values: settings(other.id),
    })
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain(OUTSIDE)
    expect(setup.fake.calls().some((call) => call.path.includes("/send/"))).toBe(false)
  })

  it("refuses to join or make rooms out of scope", async () => {
    const { setup } = await world()
    const invited = setup.fake.addRoom({
      name: "Invited",
      creator: ANN.id,
      invites: [{ userId: BOT.id, sender: ANN.id }],
    })
    await expect(ask(setup, "join_room", { room_id_or_alias: invited.id })).rejects.toThrow(OUTSIDE)
    await expect(
      ask(setup, "join_room", { room_id_or_alias: "#public:fake.test" }),
    ).rejects.toThrow(OUTSIDE)
    for (const [tool, args] of [
      ["create_room", { name: "New" }],
      ["create_dm", { user_id: ANN.id }],
    ] as const) {
      await expect(ask(setup, tool, args), tool).rejects.toThrow("may not make new rooms")
    }
    expect(setup.fake.calls("/_matrix/client/v3/createRoom")).toEqual([])
  })

  it("joins an invited room when invites are in scope and says it cannot be used yet", async () => {
    const { setup } = await world({ invites: true })
    const invited = setup.fake.addRoom({
      name: "Invited",
      creator: ANN.id,
      invites: [{ userId: BOT.id, sender: ANN.id }],
    })
    const done = await approve(
      setup,
      (await ask(setup, "join_room", { room_id_or_alias: invited.id })).id,
    )
    expect(done.status.state).toBe("succeeded")
    expect(actionResult(done).text).toContain(OUTSIDE)
    await expect(run(setup, "read_room", { room_id: invited.id })).rejects.toThrow(OUTSIDE)
  })

  it("makes a direct chat that can be used at once when both switches are on", async () => {
    const { setup } = await world({ invites: true, directRooms: true })
    const done = await approve(setup, (await ask(setup, "create_dm", { user_id: ANN.id })).id)
    expect(done.status.state).toBe("succeeded")
    expect(actionResult(done).text).not.toContain(OUTSIDE)
    const made = (actionResult(done).data as { readonly room_id: string }).room_id
    await expect(run(setup, "read_room", { room_id: made })).resolves.toBeDefined()
  })
})

describe("the media of a Matrix event", () => {
  const event = (content: Record<string, unknown>): MatrixEvent =>
    ({ type: "m.room.message", sender: ANN.id, content }) as MatrixEvent

  it("finds the file and the thumbnail of a message and of its edit", () => {
    expect(
      mediaUrisOf(
        event({
          url: "mxc://x/1",
          info: { thumbnail_url: "mxc://x/2" },
          "m.new_content": { url: "mxc://x/3" },
        }),
      ),
    ).toEqual(["mxc://x/1", "mxc://x/2", "mxc://x/3"])
    expect(mediaUrisOf(event({ body: "see mxc://x/9" }))).toEqual([])
  })
})
