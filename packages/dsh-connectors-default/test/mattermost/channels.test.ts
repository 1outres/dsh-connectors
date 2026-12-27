import { describe, expect, it } from "vitest"
import {
  ANN,
  BOB,
  BOT,
  BOT_TOKEN,
  DIRECT,
  GROUP,
  SECRET,
  TEAM,
  TOWN,
} from "../fakes/fake-mattermost/index.js"
import {
  actionResult,
  approve,
  ask,
  failureOf,
  fieldsOf,
  mattermostSetup,
  outputOf,
  run,
} from "./support/setup"

async function memberStatus(
  setup: { readonly fake: { readonly url: string } },
  channelId: string,
  userId = BOT.id,
) {
  const response = await fetch(`${setup.fake.url}/api/v4/channels/${channelId}/members/${userId}`, {
    headers: { authorization: `Bearer ${BOT_TOKEN}` },
  })
  return response.status
}

describe("Mattermost channel tools", () => {
  it("joins a public channel after approval and then lists it", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.addChannel({
      id: "channel-new",
      team_id: TEAM.id,
      type: "O",
      name: "new",
      display_name: "New",
    })
    const action = await ask(setup, "mattermost_join_channel", { channel_id: "channel-new" })
    expect(action.preview.title).toBe("Join this Mattermost channel?")
    expect(fieldsOf(action)).toMatchObject({
      Channel: expect.stringContaining("#new"),
      Team: "Team One",
      Type: "public channel",
    })
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(actionResult(done).text).toContain("Joined #new")
    expect(await memberStatus(setup, "channel-new")).toBe(200)
    const listed = outputOf(await run(setup, "mattermost_list_channels", { limit: 20 }))
    expect(
      (listed.data as { channels: { id: string }[] }).channels.some(
        (channel) => channel.id === "channel-new",
      ),
    ).toBe(true)
  })

  it("refuses to join a channel it is already in or a private channel", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    await expect(run(setup, "mattermost_join_channel", { channel_id: TOWN.id })).rejects.toThrow(
      /already a member/,
    )
    setup.fake.addChannelMember(SECRET.id, BOT.id)
    await expect(run(setup, "mattermost_join_channel", { channel_id: SECRET.id })).rejects.toThrow(
      /only public channels/,
    )
  })

  it("fails a join when the account joined before approval", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.addChannel({
      id: "channel-new",
      team_id: TEAM.id,
      type: "O",
      name: "new",
    })
    const action = await ask(setup, "mattermost_join_channel", { channel_id: "channel-new" })
    setup.fake.addChannelMember("channel-new", BOT.id)
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("joined the channel")
  })

  it("leaves a channel after approval and refuses direct messages", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const action = await ask(setup, "mattermost_leave_channel", { channel_id: TOWN.id })
    expect(action.preview.title).toBe("Leave this Mattermost channel?")
    expect(fieldsOf(action)["After leaving"]).toContain("no longer see")
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(actionResult(done).text).toContain("Left #town-square")
    expect(await memberStatus(setup, TOWN.id)).toBe(404)
    await expect(run(setup, "mattermost_leave_channel", { channel_id: DIRECT.id })).rejects.toThrow(
      /direct and group messages cannot be left/,
    )
  })

  it("refuses to leave a channel it is not in", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.fake.addChannel({
      id: "channel-new",
      team_id: TEAM.id,
      type: "O",
      name: "new",
    })
    await expect(
      run(setup, "mattermost_leave_channel", { channel_id: "channel-new" }),
    ).rejects.toThrow(/not a member/)
  })

  it("fails a leave when the account left before approval", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const action = await ask(setup, "mattermost_leave_channel", { channel_id: TOWN.id })
    await fetch(`${setup.fake.url}/api/v4/channels/${TOWN.id}/members/${BOT.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${BOT_TOKEN}` },
    })
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("no longer a member")
  })

  it("starts a direct message after approval and rejects itself or a missing user", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    await expect(
      run(setup, "mattermost_create_direct_channel", { user_id: BOT.id }),
    ).rejects.toThrow(/needs another user/)
    await expect(
      run(setup, "mattermost_create_direct_channel", { user_id: "user-missing" }),
    ).rejects.toThrow(/there is no Mattermost user user-missing/)
    const action = await ask(setup, "mattermost_create_direct_channel", { user_id: ANN.id })
    expect(action.preview.title).toBe("Start a direct message with @ann?")
    expect(fieldsOf(action)).toMatchObject({
      User: "Ann Example (@ann)",
      "Who can see it": "Only the two of you.",
    })
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(actionResult(done).text).toContain("Direct message with @ann")
    expect(actionResult(done).data).toMatchObject({ channel: { type: "D" } })
  })

  it("fails a direct message when the other user disappears before approval", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const action = await ask(setup, "mattermost_create_direct_channel", { user_id: ANN.id })
    setup.fake.users.delete(ANN.id)
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("other user is no longer available")
  })

  it("starts a group message after approval and checks the members", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    await expect(
      run(setup, "mattermost_create_group_channel", { user_ids: [ANN.id] }),
    ).rejects.toThrow(/2 to 7/)
    await expect(
      run(setup, "mattermost_create_group_channel", { user_ids: [ANN.id, BOT.id] }),
    ).rejects.toThrow(/must not include this account/)
    const action = await ask(setup, "mattermost_create_group_channel", {
      user_ids: [ANN.id, BOB.id],
    })
    expect(action.preview.title).toBe("Start a group message with @ann, @bob?")
    expect(fieldsOf(action)).toMatchObject({
      Users: "Ann Example (@ann), Bob Builder (@bob)",
      "Who can see it": "Only the participants.",
    })
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toBeUndefined()
    expect(actionResult(done).text).toContain("Group message with @ann, @bob")
    expect(actionResult(done).data).toMatchObject({ channel: { id: GROUP.id, type: "G" } })
  })

  it("fails a group message when a participant disappears before approval", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const action = await ask(setup, "mattermost_create_group_channel", {
      user_ids: [ANN.id, BOB.id],
    })
    setup.fake.users.delete(BOB.id)
    const done = await approve(setup, action.id)
    expect(failureOf(done)).toContain("participant is no longer available")
  })
})
