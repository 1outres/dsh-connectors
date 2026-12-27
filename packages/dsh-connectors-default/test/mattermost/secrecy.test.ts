import { describe, expect, it } from "vitest"
import { ANN, BOB, BOT, BOT_TOKEN, RANDOM, TEAM, TOWN } from "../fakes/fake-mattermost/index.js"
import {
  actionResult,
  approve,
  ask,
  type MattermostSetup,
  mattermostSetup,
  outputOf,
  run,
} from "./support/setup"

function seedPost(
  setup: MattermostSetup,
  {
    user_id,
    message,
    offset = 0,
    root_id,
  }: {
    readonly user_id: string
    readonly message: string
    readonly offset?: number
    readonly root_id?: string
  },
) {
  return setup.fake.addPost({
    channel_id: TOWN.id,
    user_id,
    message,
    ...(root_id === undefined ? {} : { root_id }),
    create_at: 10_000 + offset,
  })
}

async function everything(setup: MattermostSetup): Promise<unknown[]> {
  const seen: unknown[] = []
  const root = seedPost(setup, { user_id: ANN.id, message: "secrecy thread", offset: 1 })
  setup.fake.follow(BOT.id, root.id)
  seedPost(setup, { user_id: BOB.id, message: "secrecy reply", root_id: root.id, offset: 2 })
  seedPost(setup, { user_id: ANN.id, message: "secrecy search", offset: 3 })
  const ownPost = seedPost(setup, { user_id: BOT.id, message: "own secrecy post", offset: 4 })
  const reaction = seedPost(setup, { user_id: ANN.id, message: "react to this", offset: 5 })
  const file = setup.fake.addFile({
    channel_id: TOWN.id,
    user_id: ANN.id,
    name: "secret.txt",
    data: new TextEncoder().encode("secrecy file"),
  })
  setup.fake.addPost({
    channel_id: TOWN.id,
    user_id: ANN.id,
    message: "with a file",
    file_ids: [file.id],
    create_at: 10_006,
  })
  setup.fake.addChannel({
    id: "channel-new",
    team_id: TEAM.id,
    type: "O",
    name: "new",
  })
  setup.environment.files.set("/home/bot/workspace/secret.txt", new TextEncoder().encode("upload"))

  const allow = [
    { tool: "mattermost_list_teams", args: {} },
    { tool: "mattermost_list_channels", args: { limit: 20 } },
    { tool: "mattermost_search_channels", args: { team_id: TEAM.id, term: "rand" } },
    { tool: "mattermost_read_channel", args: { channel_id: TOWN.id, limit: 20 } },
    { tool: "mattermost_read_thread", args: { post_id: root.id, limit: 20 } },
    { tool: "mattermost_search_messages", args: { terms: "secrecy", limit: 20 } },
    { tool: "mattermost_search_users", args: { term: "ann" } },
    { tool: "mattermost_upload_file", args: { channel_id: TOWN.id, path: "secret.txt" } },
    { tool: "mattermost_get_file", args: { file_id: file.id, path: "saved.txt" } },
  ] as const
  for (const entry of allow) {
    seen.push({ tool: entry.tool, output: outputOf(await run(setup, entry.tool, entry.args)) })
  }

  const askEntries = [
    { tool: "mattermost_post_message", args: { channel_id: TOWN.id, message: "secrecy post" } },
    { tool: "mattermost_edit_post", args: { post_id: ownPost.id, message: "edited secrecy post" } },
    { tool: "mattermost_delete_post", args: { post_id: ownPost.id } },
    { tool: "mattermost_add_reaction", args: { post_id: reaction.id, emoji_name: "smile" } },
    { tool: "mattermost_join_channel", args: { channel_id: "channel-new" } },
    { tool: "mattermost_leave_channel", args: { channel_id: RANDOM.id } },
    { tool: "mattermost_create_direct_channel", args: { user_id: ANN.id } },
    {
      tool: "mattermost_create_group_channel",
      args: { user_ids: [ANN.id, BOB.id] },
    },
  ] as const
  for (const entry of askEntries) {
    const action = await ask(setup, entry.tool, entry.args)
    seen.push({
      tool: entry.tool,
      preview: action.preview,
      snapshot: action.snapshot,
      args: action.args,
    })
    const done = await approve(setup, action.id)
    seen.push({ tool: entry.tool, status: done.status, output: actionResult(done) })
  }

  setup.fake.fail("/api/v4/users/me/teams", {
    status: 500,
    id: "api.context.internal_error.app_error",
    message: "Server error.",
  })
  try {
    await run(setup, "mattermost_list_teams", {})
  } catch (error) {
    seen.push({ error: String(error) })
  }
  return seen
}

describe("the Mattermost access token", () => {
  it("never appears in a result, a preview, a snapshot, an error or a saved file", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const response = await fetch(`${setup.fake.url}/api/v4/users/me`, {
      headers: { authorization: `Bearer ${BOT_TOKEN}` },
    })
    expect(await response.text()).toContain("bot")
    const seen = await everything(setup)
    const shown = JSON.stringify({
      seen,
      files: [...setup.environment.files.entries()],
      panel: setup.panel.snapshot(),
      log: setup.log,
      ledger: setup.ledger.list("b1"),
      connections: setup.connectionStore.list(),
    })
    expect(shown).not.toContain(BOT_TOKEN)
  })
})
