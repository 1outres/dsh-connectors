import { describe, expect, it } from "vitest"
import { ANN, BOT } from "./support/fake-matrix"
import { approve, ask, failureOf, matrixSetup, run } from "./support/setup"

async function world() {
  const setup = await matrixSetup()
  await setup.ready()
  const room = setup.fake.addRoom({ name: "Team" })
  setup.fake.join(room.id, ANN.id)
  return { setup, room }
}

describe("Matrix errors", () => {
  it("tells how long to wait when the homeserver is rate limited", async () => {
    const { setup, room } = await world()
    setup.fake.failNext("GET", `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/messages`, {
      status: 429,
      body: { errcode: "M_LIMIT_EXCEEDED", error: "Too many requests", retry_after_ms: 7000 },
      headers: { "retry-after": "7" },
    })
    await expect(run(setup, "read_room", { room_id: room.id })).rejects.toThrow(
      "Matrix is busy (rate limited). Try again in 7 seconds.",
    )
  })

  it("reads the server's message when it refuses an operation", async () => {
    const { setup, room } = await world()
    setup.fake.failNext("GET", `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/messages`, {
      status: 403,
      body: { errcode: "M_FORBIDDEN", error: "Not allowed here" },
    })
    await expect(run(setup, "read_room", { room_id: room.id })).rejects.toThrow(
      "Matrix refused this (HTTP 403): Not allowed here.",
    )
  })

  it("says the homeserver may be older than Matrix v1.12 when an endpoint is unknown", async () => {
    const { setup, room } = await world()
    setup.fake.failNext("GET", `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/messages`, {
      status: 404,
      body: { errcode: "M_UNRECOGNIZED", error: "Unknown endpoint" },
    })
    await expect(run(setup, "read_room", { room_id: room.id })).rejects.toThrow(
      "It may be older than Matrix v1.12.",
    )
  })

  it("says the token was not accepted and does not include the token", async () => {
    const { setup, room } = await world()
    setup.fake.failNext("GET", `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/messages`, {
      status: 401,
      body: { errcode: "M_UNKNOWN_TOKEN", error: "Unrecognised access token." },
    })
    const error = await run(setup, "read_room", { room_id: room.id }).catch(
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain("did not accept the access token")
    expect((error as Error).message).toContain("Enter a new access token.")
    expect((error as Error).message).not.toContain(BOT.token)
  })

  it("says when an answer is not Matrix JSON", async () => {
    const { setup, room } = await world()
    setup.fake.failNext("GET", `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/messages`, {
      status: 200,
      text: "<html>not matrix</html>",
      contentType: "text/html",
    })
    await expect(run(setup, "read_room", { room_id: room.id })).rejects.toThrow(
      "did not have the expected shape: it is not JSON",
    )
  })

  it("shows where a homeserver URL forwards", async () => {
    const { setup, room } = await world()
    const target = "https://matrix.example.org/_matrix/client/v3/sync"
    setup.fake.failNext("GET", `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/messages`, {
      status: 302,
      headers: { location: target },
    })
    await expect(run(setup, "read_room", { room_id: room.id })).rejects.toThrow(
      `The homeserver URL forwards to ${target}. Enter that URL instead.`,
    )
  })

  it("says a reaction already exists", async () => {
    const { setup, room } = await world()
    const target = setup.fake.addMessage(room.id, ANN.id, "nice")
    const action = await ask(setup, "react", {
      room_id: room.id,
      event_id: target.event_id,
      key: "👍",
    })
    setup.fake.failNext(
      "PUT",
      `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/send/m.reaction/txn-1`,
      { status: 400, body: { errcode: "M_DUPLICATE_ANNOTATION", error: "Already reacted" } },
    )
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("failed")
    expect(failureOf(done)).toBe("You already gave this reaction.")
  })

  it("gives the administrator contact when the homeserver is out of resources", async () => {
    const { setup, room } = await world()
    setup.fake.failNext("GET", `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/messages`, {
      status: 400,
      body: {
        errcode: "M_RESOURCE_LIMIT_EXCEEDED",
        error: "The server is out of resources",
        admin_contact: "mailto:admin@example.org",
      },
    })
    await expect(run(setup, "read_room", { room_id: room.id })).rejects.toThrow(
      "The homeserver administrator can be reached at mailto:admin@example.org.",
    )
  })
})
