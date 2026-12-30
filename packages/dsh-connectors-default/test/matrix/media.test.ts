import { describe, expect, it } from "vitest"
import { ANN, BOT } from "./support/fake-matrix"
import {
  actionResult,
  approve,
  ask,
  failureOf,
  fieldsOf,
  type MatrixSetup,
  matrixSetup,
  run,
} from "./support/setup"

const bytes = (text: string) => new TextEncoder().encode(text)

function mediaMessage(setup: MatrixSetup) {
  const room = setup.fake.addRoom({ name: "Files" })
  const mxc = setup.fake.storeMedia(bytes("hello"), "text/plain", "note.txt")
  const event = setup.fake.addMessage(room.id, BOT.id, "note.txt", { msgtype: "m.file", url: mxc })
  return { mxc, place: { room_id: room.id, event_id: event.event_id } }
}

describe("Matrix media", () => {
  it("downloads with the access token, follows the redirect without it and saves the file", async () => {
    const setup = await matrixSetup({ redirectMedia: true })
    await setup.ready()
    const { mxc, place } = mediaMessage(setup)
    const mediaId = mxc.split("/").pop() ?? ""
    const reply = await run(setup, "download_media", { ...place, mxc, path: "note.txt" })
    expect(reply.text).toContain("Saved /home/bot/workspace/note.txt (5 B, text/plain).")
    expect(
      new TextDecoder().decode(setup.environment.files.get("/home/bot/workspace/note.txt")),
    ).toBe("hello")
    const [first] = setup.fake.calls(`/_matrix/client/v1/media/download/fake.test/${mediaId}`)
    expect(first?.headers.authorization).toBe(`Bearer ${BOT.token}`)
    expect(setup.fetches).toEqual([
      {
        url: `${setup.fake.cdnUrl}/media/fake.test/${mediaId}`,
        method: "GET",
        headers: {},
      },
    ])
    expect(setup.fetches[0]?.headers).not.toHaveProperty("authorization")
    expect(setup.fake.cdnCalls(`/media/fake.test/${mediaId}`)).toHaveLength(1)
  })

  it("does not save a file above the download limit", async () => {
    const setup = await matrixSetup({ maxDownloadBytes: 4 })
    await setup.ready()
    const { mxc, place } = mediaMessage(setup)
    await expect(run(setup, "download_media", { ...place, mxc, path: "note.txt" })).rejects.toThrow(
      "larger than 4 bytes",
    )
    expect(setup.environment.files.has("/home/bot/workspace/note.txt")).toBe(false)
  })

  it("does not download media that the given event does not have", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const { place } = mediaMessage(setup)
    const other = setup.fake.storeMedia(bytes("other"), "text/plain", "other.txt")
    await expect(
      run(setup, "download_media", { ...place, mxc: other, path: "other.txt" }),
    ).rejects.toThrow("does not have the media")
    expect(setup.fake.calls().some((call) => call.path.includes("/media/download/"))).toBe(false)
  })

  it("uploads a file and sends it as an image with caption, reply and thread", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team" })
    setup.fake.join(room.id, ANN.id)
    const root = setup.fake.addMessage(room.id, ANN.id, "root")
    setup.environment.files.set("/home/bot/workspace/pic.png", bytes("12345"))
    const action = await ask(setup, "send_media", {
      room_id: room.id,
      path: "pic.png",
      caption: "look",
      reply_to_event_id: root.event_id,
      thread_root_event_id: root.event_id,
    })
    expect(action.preview.title).toBe("Send this file to Matrix?")
    expect(fieldsOf(action)).toMatchObject({
      Room: `Team (${room.id})`,
      File: "pic.png (image/png, 5 B)",
      As: "image",
      Caption: "look",
      "Reply to": "@ann:fake.test: root",
      "Thread root": "@ann:fake.test: root",
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    const upload = setup.fake.calls("/_matrix/media/v3/upload")[0]
    expect(upload?.headers["content-type"]).toBe("image/png")
    expect(upload?.query.filename).toBe("pic.png")
    expect(upload?.body.toString("utf8")).toBe("12345")
    const sent = setup.fake.rooms.get(room.id)?.events.at(-1)
    const contentUri = sent?.content.url
    expect(typeof contentUri).toBe("string")
    expect(sent).toMatchObject({
      type: "m.room.message",
      content: {
        msgtype: "m.image",
        body: "look",
        info: { mimetype: "image/png", size: 5 },
        "m.relates_to": {
          rel_type: "m.thread",
          event_id: root.event_id,
          is_falling_back: false,
          "m.in_reply_to": { event_id: root.event_id },
        },
      },
    })
    expect(actionResult(done).data).toMatchObject({
      room_id: room.id,
      name: "pic.png",
      contentType: "image/png",
      size: 5,
      kind: "image",
      media: contentUri,
    })
  })

  it("does not upload when the file changes while it waits", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team" })
    setup.environment.files.set("/home/bot/workspace/pic.png", bytes("12345"))
    const action = await ask(setup, "send_media", { room_id: room.id, path: "pic.png" })
    setup.environment.files.set("/home/bot/workspace/pic.png", bytes("123456"))
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("failed")
    expect(failureOf(done)).toContain("file changed since it was shown for approval")
    expect(setup.fake.calls("/_matrix/media/v3/upload")).toEqual([])
  })

  it("refuses a file above the upload limit before asking", async () => {
    const setup = await matrixSetup({ maxUploadBytes: 4 })
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team" })
    setup.environment.files.set("/home/bot/workspace/pic.png", bytes("12345"))
    await expect(ask(setup, "send_media", { room_id: room.id, path: "pic.png" })).rejects.toThrow(
      "larger than 4 bytes",
    )
    expect(setup.fake.calls("/_matrix/media/v3/upload")).toEqual([])
  })

  it("says the upload happened when sending the uploaded file fails", async () => {
    const setup = await matrixSetup()
    await setup.ready()
    const room = setup.fake.addRoom({ name: "Team" })
    setup.environment.files.set("/home/bot/workspace/pic.png", bytes("12345"))
    const action = await ask(setup, "send_media", { room_id: room.id, path: "pic.png" })
    const path = `/_matrix/client/v3/rooms/${encodeURIComponent(room.id)}/send/m.room.message/txn-1`
    setup.fake.failNext("PUT", path, {
      status: 500,
      body: { errcode: "M_UNKNOWN", error: "The fake server failed." },
    })
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("failed")
    expect(failureOf(done)).toContain("The file was uploaded as mxc://fake.test/")
    expect(failureOf(done)).toContain("sending it failed")
    expect(setup.fake.media.size).toBe(1)
  })
})
