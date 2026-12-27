import { describe, expect, it } from "vitest"
import { ACCOUNT_ID, R2_BUCKET } from "../fakes/fake-cloudflare"
import {
  approve,
  ask,
  type CloudflareSetup,
  cloudflareSetup,
  failureOf,
  fieldsOf,
  run,
} from "./support/setup"

const bucketOf = (setup: CloudflareSetup, name = R2_BUCKET) => {
  const bucket = setup.fake.r2.get(name)
  if (bucket === undefined) throw new Error("no R2 bucket")
  return bucket
}

describe("Cloudflare R2", () => {
  it("lists buckets in the jurisdiction the caller gives", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const us = await run(setup, "list_r2_buckets", { account_id: ACCOUNT_ID })
    expect(us.text).toContain(R2_BUCKET)
    const eu = await run(setup, "list_r2_buckets", { account_id: ACCOUNT_ID, jurisdiction: "eu" })
    expect(eu.text).toContain("eu-bucket")
    const calls = setup.fake.calls(`/accounts/${ACCOUNT_ID}/r2/buckets`)
    expect(calls[0]?.headers["cf-r2-jurisdiction"]).toBeUndefined()
    expect(calls.at(-1)?.headers["cf-r2-jurisdiction"]).toBe("eu")
  })

  it("lists objects with a prefix", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "list_r2_objects", {
      account_id: ACCOUNT_ID,
      bucket: R2_BUCKET,
      prefix: "logs/",
      per_page: 10,
    })
    const [call] = setup.fake.calls(`/accounts/${ACCOUNT_ID}/r2/buckets/${R2_BUCKET}/objects`)
    expect(call?.query).toEqual({ prefix: "logs/", per_page: "10" })
    expect(reply.text).toContain("logs/hello.txt")
    expect((reply.data as { result: { objects: { key: string }[] } }).result.objects[0]?.key).toBe(
      "logs/hello.txt",
    )
  })

  it("saves an object into a file", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "get_r2_object", {
      account_id: ACCOUNT_ID,
      bucket: R2_BUCKET,
      key: "logs/hello.txt",
      path: "downloads/hello.txt",
    })
    expect(reply.text).toContain("Saved 13 B")
    expect(
      new TextDecoder().decode(
        setup.environment.files.get("/home/bot/workspace/downloads/hello.txt"),
      ),
    ).toBe("hello from R2")
    expect((reply.data as { result: { bytes: number; contentType: string } }).result).toMatchObject(
      {
        bytes: 13,
        contentType: "text/plain",
      },
    )
  })

  it("does not save an object larger than the download limit", async () => {
    const setup = await cloudflareSetup({ maxDownloadBytes: 5 })
    await setup.ready()
    await expect(
      run(setup, "get_r2_object", {
        account_id: ACCOUNT_ID,
        bucket: R2_BUCKET,
        key: "logs/hello.txt",
        path: "downloads/hello.txt",
      }),
    ).rejects.toThrow("larger than 5 bytes; it was not saved")
    expect(setup.environment.files.has("/home/bot/workspace/downloads/hello.txt")).toBe(false)
  })

  it("asks before uploading a file and shows whether it replaces an object", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.environment.files.set(
      "/home/bot/workspace/report.txt",
      new TextEncoder().encode("report body"),
    )
    const action = await ask(setup, "put_r2_object", {
      account_id: ACCOUNT_ID,
      bucket: R2_BUCKET,
      key: "uploads/report.txt",
      path: "report.txt",
    })
    expect(action.preview.title).toBe("Upload this R2 object?")
    expect(fieldsOf(action)).toMatchObject({
      Bucket: R2_BUCKET,
      Key: "uploads/report.txt",
      Source: "report.txt",
      "Content type": "text/plain",
      "Existing object": "none",
      Action: "create a new object",
    })
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(bucketOf(setup).objects.get("uploads/report.txt")?.data).toEqual(
      new TextEncoder().encode("report body"),
    )
  })

  it("asks before deleting an object and fails when the object changed", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "delete_r2_object", {
      account_id: ACCOUNT_ID,
      bucket: R2_BUCKET,
      key: "logs/hello.txt",
    })
    expect(action.preview.title).toBe("Delete this R2 object?")
    expect(fieldsOf(action)).toMatchObject({ Bucket: R2_BUCKET, Key: "logs/hello.txt" })
    const object = bucketOf(setup).objects.get("logs/hello.txt")
    if (object === undefined) throw new Error("no object")
    bucketOf(setup).objects.set("logs/hello.txt", {
      ...object,
      data: new TextEncoder().encode("changed"),
    })
    const failed = await approve(setup, action.id)
    expect(failed.status.state).toBe("failed")
    expect(failureOf(failed)).toContain("R2 object changed")
  })

  it("marks R2 reads and file tools correctly", async () => {
    const setup = await cloudflareSetup()
    for (const name of ["list_r2_buckets", "list_r2_objects"]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "allow" })
      expect(tool?.readOnly).toBe(true)
      expect(tool?.description).toContain("outside data")
    }
    const get = setup.connector.tools.find((item) => item.name === "get_r2_object")
    expect(get?.permission).toMatchObject({ default: "allow" })
    expect(get?.readOnly).toBeUndefined()
    expect(get?.requires).toEqual(["files.write"])
    for (const name of ["put_r2_object", "delete_r2_object"]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "ask" })
      expect(tool?.exclusive).toBe("r2-write")
      expect(tool?.description).toContain("owner is asked first")
    }
    expect(setup.connector.tools.find((item) => item.name === "put_r2_object")?.requires).toEqual([
      "files.read",
    ])
  })
})
