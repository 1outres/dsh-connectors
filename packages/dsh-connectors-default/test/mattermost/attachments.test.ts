import { describe, expect, it } from "vitest"
import { ANN, ANN_TOKEN, TOWN } from "../fakes/fake-mattermost/index.js"
import {
  actionResult,
  approve,
  ask,
  fieldsOf,
  mattermostSetup,
  outputOf,
  run,
} from "./support/setup"

const encode = (text: string) => new TextEncoder().encode(text)

async function fileInfoStatus(setup: { readonly fake: { readonly url: string } }, id: string) {
  const response = await fetch(`${setup.fake.url}/api/v4/files/${id}/info`, {
    headers: { authorization: `Bearer ${ANN_TOKEN}` },
  })
  return response.status
}

describe("Mattermost files", () => {
  it("uploads raw bytes, keeps the file private, and attaches it after approval", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.environment.files.set("/home/bot/workspace/note.txt", encode("hello"))
    const uploaded = outputOf(
      await run(setup, "mattermost_upload_file", {
        channel_id: TOWN.id,
        path: "note.txt",
      }),
    )
    const file = (
      uploaded.data as { file: { id: string; name: string; size: number; mimeType: string } }
    ).file
    expect(file).toMatchObject({ name: "note.txt", size: 5, mimeType: "text/plain" })
    expect(uploaded.text).toContain("Only this account can see it")
    const [call] = setup.fake.calls("/api/v4/files")
    expect(call?.query).toEqual({ channel_id: TOWN.id, filename: "note.txt" })
    expect(call?.body.toString("utf8")).toBe("hello")
    expect(await fileInfoStatus(setup, file.id)).toBe(404)
    const action = await ask(setup, "mattermost_post_message", {
      channel_id: TOWN.id,
      message: "with file",
      file_ids: [file.id],
    })
    expect(fieldsOf(action)).toMatchObject({
      Files: expect.stringContaining("note.txt"),
    })
    const done = await approve(setup, action.id)
    expect(actionResult(done).data).toMatchObject({ post: { files: [{ name: "note.txt" }] } })
    expect(await fileInfoStatus(setup, file.id)).toBe(200)
  })

  it("takes the file type from the name override", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    setup.environment.files.set("/home/bot/workspace/note.txt", encode("hello"))
    const uploaded = outputOf(
      await run(setup, "mattermost_upload_file", {
        channel_id: TOWN.id,
        path: "note.txt",
        name: "photo.png",
      }),
    )
    expect((uploaded.data as { file: { mimeType: string } }).file.mimeType).toBe("image/png")
  })

  it("refuses an upload above the upload limit", async () => {
    const setup = await mattermostSetup({ maxUploadBytes: 3 })
    await setup.ready()
    setup.environment.files.set("/home/bot/workspace/note.txt", encode("hello"))
    await expect(
      run(setup, "mattermost_upload_file", { channel_id: TOWN.id, path: "note.txt" }),
    ).rejects.toThrow(/larger than 3 bytes/)
    expect(setup.fake.files.size).toBe(0)
  })

  it("saves a posted file and refuses a file above the download limit", async () => {
    const setup = await mattermostSetup()
    await setup.ready()
    const file = setup.fake.addFile({
      channel_id: TOWN.id,
      user_id: ANN.id,
      name: "report.txt",
      data: encode("hello"),
    })
    setup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "report",
      file_ids: [file.id],
      create_at: 2_000,
    })
    const saved = outputOf(
      await run(setup, "mattermost_get_file", { file_id: file.id, path: "saved.txt" }),
    )
    expect(saved.data).toMatchObject({
      path: "/home/bot/workspace/saved.txt",
      bytes: 5,
      contentType: "text/plain",
      name: "report.txt",
    })
    expect(
      new TextDecoder().decode(setup.environment.files.get("/home/bot/workspace/saved.txt")),
    ).toBe("hello")
    const limitedSetup = await mattermostSetup({ maxDownloadBytes: 3 })
    await limitedSetup.ready()
    const big = limitedSetup.fake.addFile({
      channel_id: TOWN.id,
      user_id: ANN.id,
      name: "report.txt",
      data: encode("hello"),
    })
    limitedSetup.fake.addPost({
      channel_id: TOWN.id,
      user_id: ANN.id,
      message: "report",
      file_ids: [big.id],
      create_at: 2_000,
    })
    await expect(
      run(limitedSetup, "mattermost_get_file", { file_id: big.id, path: "saved.txt" }),
    ).rejects.toThrow(/downloads files up to 3 B/)
    expect(limitedSetup.environment.files.has("/home/bot/workspace/saved.txt")).toBe(false)
  })
})
