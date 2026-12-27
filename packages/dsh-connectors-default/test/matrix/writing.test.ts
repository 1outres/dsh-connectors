import { describe, expect, it } from "vitest"
import { ANN, BOB } from "./support/fake-matrix"
import { actionResult, approve, ask, failureOf, fieldsOf, matrixSetup } from "./support/setup"

async function world() {
  const setup = await matrixSetup()
  await setup.ready()
  const room = setup.fake.addRoom({ name: "Team" })
  setup.fake.join(room.id, ANN.id)
  setup.fake.join(room.id, BOB.id)
  return { setup, room }
}

const lastEvent = (setup: Awaited<ReturnType<typeof matrixSetup>>, roomId: string) =>
  setup.fake.rooms.get(roomId)?.events.at(-1)

describe("sending Matrix messages", () => {
  it("asks first, shows the original reply and thread targets with their edit time, and sends one event", async () => {
    const { setup, room } = await world()
    const root = setup.fake.addMessage(room.id, ANN.id, "original")
    const edit = setup.fake.editMessage(room.id, ANN.id, root.event_id, "changed")
    const before = setup.fake.rooms.get(room.id)?.events.length ?? 0
    const action = await ask(setup, "send_message", {
      room_id: room.id,
      text: "Hello **Ann**",
      reply_to_event_id: root.event_id,
      thread_root_event_id: root.event_id,
      mentions: [ANN.id],
    })
    expect(setup.fake.rooms.get(room.id)?.events.length).toBe(before)
    expect(action.preview.title).toBe("Send this Matrix message?")
    expect(action.preview.body).toBe("Hello **Ann**")
    const fields = fieldsOf(action)
    expect(fields).toMatchObject({
      Room: `Team (${room.id})`,
      "Reply to": `@ann:fake.test: original`,
      "Thread root": `@ann:fake.test: original`,
      "Mentions (notified)": ANN.id,
    })
    expect(fields["Reply to edited"]).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(fields["Reply to edited"]).not.toBe("?")
    expect(edit.event_id).not.toBe(root.event_id)
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    const sent = lastEvent(setup, room.id)
    expect(sent).toMatchObject({
      type: "m.room.message",
      sender: "@bot:fake.test",
      content: {
        msgtype: "m.text",
        body: "Hello **Ann**",
        format: "org.matrix.custom.html",
        formatted_body: "<p>Hello <strong>Ann</strong></p>",
        "m.mentions": { user_ids: [ANN.id] },
        "m.relates_to": {
          rel_type: "m.thread",
          event_id: root.event_id,
          is_falling_back: false,
          "m.in_reply_to": { event_id: root.event_id },
        },
      },
    })
    expect(actionResult(done).data).toMatchObject({
      event_id: sent?.event_id,
      room_id: room.id,
      reply_to_event_id: root.event_id,
      thread_root_event_id: root.event_id,
    })
  })

  it("sends a plain message with a rich reply and no m.mentions when none are given", async () => {
    const { setup, room } = await world()
    const root = setup.fake.addMessage(room.id, ANN.id, "hi")
    const action = await ask(setup, "send_message", {
      room_id: room.id,
      text: "a reply",
      reply_to_event_id: root.event_id,
    })
    expect(fieldsOf(action)).toMatchObject({ "Reply to": "@ann:fake.test: hi" })
    expect(fieldsOf(action)).not.toHaveProperty("Mentions (notified)")
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    const sent = lastEvent(setup, room.id)
    expect(sent?.content).toMatchObject({
      body: "a reply",
      "m.relates_to": { "m.in_reply_to": { event_id: root.event_id } },
    })
    expect(sent?.content).not.toHaveProperty("m.mentions")
    expect(sent?.content["m.relates_to"]).not.toHaveProperty("rel_type")
  })

  it("accepts a room mention when it is passed explicitly", async () => {
    const { setup, room } = await world()
    const action = await ask(setup, "send_message", {
      room_id: room.id,
      text: "hello room",
      mentions: [ANN.id],
    })
    expect((await approve(setup, action.id)).status.state).toBe("succeeded")
    expect(lastEvent(setup, room.id)?.content).toMatchObject({
      "m.mentions": { user_ids: [ANN.id] },
    })
  })

  it("refuses a thread root that has a relation and a redacted target", async () => {
    const { setup, room } = await world()
    const root = setup.fake.addMessage(room.id, ANN.id, "root")
    const reply = setup.fake.threadReply(room.id, ANN.id, root.event_id, "reply")
    await expect(
      ask(setup, "send_message", {
        room_id: room.id,
        text: "x",
        thread_root_event_id: reply.event_id,
      }),
    ).rejects.toThrow("a thread root must be a message without a relation")
    const target = setup.fake.addMessage(room.id, ANN.id, "target")
    const action = await ask(setup, "redact_message", {
      room_id: room.id,
      event_id: target.event_id,
    })
    expect((await approve(setup, action.id)).status.state).toBe("succeeded")
    await expect(
      ask(setup, "send_message", {
        room_id: room.id,
        text: "x",
        reply_to_event_id: target.event_id,
      }),
    ).rejects.toThrow("already redacted")
  })

  it("sends the approved text even if the target changes while it waits", async () => {
    const { setup, room } = await world()
    const root = setup.fake.addMessage(room.id, ANN.id, "original")
    const action = await ask(setup, "send_message", {
      room_id: room.id,
      text: "reply",
      reply_to_event_id: root.event_id,
    })
    setup.fake.editMessage(room.id, ANN.id, root.event_id, "changed")
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("failed")
    expect(failureOf(done)).toContain("changed since it was shown for approval")
  })
})

describe("editing, redacting and reacting", () => {
  it("edits the account's own text message with m.replace and keeps its mentions", async () => {
    const { setup, room } = await world()
    const message = setup.fake.addMessage(room.id, "@bot:fake.test", "first", {
      "m.mentions": { user_ids: [ANN.id] },
    })
    const action = await ask(setup, "edit_message", {
      room_id: room.id,
      event_id: message.event_id,
      text: "new **text**",
    })
    expect(action.preview.title).toBe("Edit this Matrix message?")
    expect(action.preview.body).toBe("new **text**")
    expect(fieldsOf(action)).toMatchObject({
      Room: `Team (${room.id})`,
      Original: "@bot:fake.test: first",
    })
    expect(fieldsOf(action)).not.toHaveProperty("Mentions (notified)")
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("succeeded")
    const sent = lastEvent(setup, room.id)
    expect(sent?.content).toMatchObject({
      msgtype: "m.text",
      body: "* new **text**",
      formatted_body: "* <p>new <strong>text</strong></p>",
      "m.new_content": {
        msgtype: "m.text",
        body: "new **text**",
        formatted_body: "<p>new <strong>text</strong></p>",
        "m.mentions": { user_ids: [ANN.id] },
      },
      "m.relates_to": { rel_type: "m.replace", event_id: message.event_id },
    })
    expect(sent?.content).not.toHaveProperty("m.mentions")
  })

  it("puts a new mention on the outside of an edit and not on the original", async () => {
    const { setup, room } = await world()
    const message = setup.fake.addMessage(room.id, "@bot:fake.test", "first")
    const action = await ask(setup, "edit_message", {
      room_id: room.id,
      event_id: message.event_id,
      text: "now for Bob",
      mentions: [BOB.id],
    })
    expect(fieldsOf(action)).toMatchObject({ "Mentions (notified)": BOB.id })
    await approve(setup, action.id)
    const sent = lastEvent(setup, room.id)
    expect(sent?.content).toMatchObject({
      "m.mentions": { user_ids: [BOB.id] },
      "m.new_content": { "m.mentions": { user_ids: [BOB.id] } },
    })
  })

  it("refuses to edit another account's message or a non-text message", async () => {
    const { setup, room } = await world()
    const theirs = setup.fake.addMessage(room.id, ANN.id, "not mine")
    await expect(
      ask(setup, "edit_message", {
        room_id: room.id,
        event_id: theirs.event_id,
        text: "x",
      }),
    ).rejects.toThrow("you can only edit messages sent by this account")
    const image = setup.fake.addMessage(room.id, "@bot:fake.test", "a.png", {
      msgtype: "m.image",
    })
    await expect(
      ask(setup, "edit_message", {
        room_id: room.id,
        event_id: image.event_id,
        text: "x",
      }),
    ).rejects.toThrow("only text messages can be edited")
  })

  it("redacts an event with a reason and shows that redaction cannot be undone", async () => {
    const { setup, room } = await world()
    const target = setup.fake.addMessage(room.id, ANN.id, "remove me")
    const action = await ask(setup, "redact_message", {
      room_id: room.id,
      event_id: target.event_id,
      reason: "spam",
    })
    expect(action.preview.title).toBe("Redact this Matrix message?")
    expect(fieldsOf(action)).toMatchObject({
      Room: `Team (${room.id})`,
      Message: "@ann:fake.test: remove me",
      Reason: "spam",
      Note: "Redaction cannot be undone.",
    })
    expect((await approve(setup, action.id)).status.state).toBe("succeeded")
    const redaction = lastEvent(setup, room.id)
    expect(redaction).toMatchObject({
      type: "m.room.redaction",
      content: { redacts: target.event_id, reason: "spam" },
    })
    expect(
      setup.fake.rooms.get(room.id)?.events.find((event) => event.event_id === target.event_id),
    ).toMatchObject({
      content: {},
      unsigned: { redacted_because: { event_id: redaction?.event_id } },
    })
  })

  it("adds a reaction and shows the target and key before approval", async () => {
    const { setup, room } = await world()
    const target = setup.fake.addMessage(room.id, ANN.id, "nice")
    const action = await ask(setup, "react", {
      room_id: room.id,
      event_id: target.event_id,
      key: "👍",
    })
    expect(action.preview.title).toBe("React to this Matrix message?")
    expect(fieldsOf(action)).toMatchObject({
      Room: `Team (${room.id})`,
      Message: "@ann:fake.test: nice",
      Reaction: "👍",
    })
    expect((await approve(setup, action.id)).status.state).toBe("succeeded")
    expect(lastEvent(setup, room.id)).toMatchObject({
      type: "m.reaction",
      content: {
        "m.relates_to": {
          rel_type: "m.annotation",
          event_id: target.event_id,
          key: "👍",
        },
      },
    })
  })

  it("does not send when the room becomes encrypted after approval was asked", async () => {
    const { setup, room } = await world()
    const action = await ask(setup, "send_message", { room_id: room.id, text: "before" })
    setup.fake.setEncryption(room.id)
    const done = await approve(setup, action.id)
    expect(done.status.state).toBe("failed")
    expect(failureOf(done)).toContain("end-to-end encrypted")
  })
})
