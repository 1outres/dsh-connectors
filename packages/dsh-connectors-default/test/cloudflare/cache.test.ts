import { describe, expect, it } from "vitest"
import { ZONE_ID, ZONE_NAME } from "../fakes/fake-cloudflare"
import {
  approve,
  ask,
  type CloudflareSetup,
  cloudflareSetup,
  failureOf,
  fieldsOf,
  run,
} from "./support/setup"

const zoneOf = (setup: CloudflareSetup) => {
  const zone = setup.fake.zones.get(ZONE_ID)
  if (zone === undefined) throw new Error("no zone")
  return zone
}

describe("Cloudflare cache purge", () => {
  it("asks before purging files and sends the file list", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "purge_cache", {
      zone_id: ZONE_ID,
      files: ["https://www.example.com/a.png"],
    })
    expect(action.preview.title).toBe("Purge this zone's cache?")
    expect(fieldsOf(action)).toMatchObject({
      Zone: ZONE_NAME,
      Mode: "files",
      Items: "1 item(s): https://www.example.com/a.png",
    })
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(setup.fake.purges).toEqual([
      { zone: ZONE_ID, body: { files: ["https://www.example.com/a.png"] } },
    ])
  })

  it("asks before purging everything and adds a warning", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "purge_cache", {
      zone_id: ZONE_ID,
      purge_everything: true,
    })
    expect(fieldsOf(action)).toMatchObject({
      Zone: ZONE_NAME,
      Mode: "everything",
      Items: "all cached content in the zone",
    })
    expect(fieldsOf(action).Warning).toContain("removes all cached content")
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(setup.fake.purges).toEqual([{ zone: ZONE_ID, body: { purge_everything: true } }])
  })

  it("refuses more than one purge target", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    await expect(
      run(setup, "purge_cache", {
        zone_id: ZONE_ID,
        files: ["https://www.example.com/a.png"],
        tags: ["asset"],
      }),
    ).rejects.toThrow("exactly one")
    await expect(
      run(setup, "purge_cache", {
        zone_id: ZONE_ID,
        purge_everything: false,
      }),
    ).rejects.toThrow("purge_everything must be true")
  })

  it("stops when the zone changed while waiting", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "purge_cache", {
      zone_id: ZONE_ID,
      tags: ["asset"],
    })
    zoneOf(setup).name = "moved.example.com"
    const failed = await approve(setup, action.id)
    expect(failed.status.state).toBe("failed")
    expect(failureOf(failed)).toContain("zone changed")
  })

  it("marks the purge as ask-first and exclusive", async () => {
    const setup = await cloudflareSetup()
    const tool = setup.connector.tools.find((item) => item.name === "purge_cache")
    expect(tool?.permission).toMatchObject({ default: "ask" })
    expect(tool?.readOnly).toBeUndefined()
    expect(tool?.exclusive).toBe("cache-purge")
    expect(tool?.description).toContain("owner is asked first")
    expect(tool?.description).toContain("outside data")
  })
})
