import { describe, expect, it } from "vitest"
import { ACCOUNT_ID, KV_NAMESPACE_ID } from "../fakes/fake-cloudflare"
import {
  approve,
  ask,
  type CloudflareSetup,
  cloudflareSetup,
  failureOf,
  fieldsOf,
  resultOf,
  run,
} from "./support/setup"

const namespaceOf = (setup: CloudflareSetup) => {
  const namespace = setup.fake.kv.get(KV_NAMESPACE_ID)
  if (namespace === undefined) throw new Error("no KV namespace")
  return namespace
}

describe("Cloudflare Workers KV", () => {
  it("lists namespaces and keys", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const namespaces = await run(setup, "list_kv_namespaces", { account_id: ACCOUNT_ID })
    const [namespaceCall] = setup.fake.calls(`/accounts/${ACCOUNT_ID}/storage/kv/namespaces`)
    expect(namespaceCall?.query).toEqual({ page: "1", per_page: "20" })
    expect(namespaces.text).toContain("example")
    const keys = await run(setup, "list_kv_keys", {
      account_id: ACCOUNT_ID,
      namespace_id: KV_NAMESPACE_ID,
      prefix: "g",
      limit: 10,
    })
    const [keysCall] = setup.fake.calls(
      `/accounts/${ACCOUNT_ID}/storage/kv/namespaces/${KV_NAMESPACE_ID}/keys`,
    )
    expect(keysCall?.query).toEqual({ prefix: "g", limit: "10" })
    expect(keys.text).toContain("greeting")
    expect(keys.text).toContain("metadata")
    expect(
      (resultOf(keys) as { keys: { name: string; metadata: unknown }[] }).keys[0],
    ).toMatchObject({
      name: "greeting",
      metadata: { source: "test" },
    })
  })

  it("reads a value and continues from an offset", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const first = await run(setup, "get_kv_value", {
      account_id: ACCOUNT_ID,
      namespace_id: KV_NAMESPACE_ID,
      key: "greeting",
    })
    expect(first.text).toContain("hello")
    expect(first.text).toContain("expires 1900000000")
    expect(resultOf(first)).toMatchObject({ key: "greeting", offset: 0, shown: 5, total: 5 })
    const rest = await run(setup, "get_kv_value", {
      account_id: ACCOUNT_ID,
      namespace_id: KV_NAMESPACE_ID,
      key: "greeting",
      offset: 1,
    })
    expect(rest.text).toContain("ello")
    expect(resultOf(rest)).toMatchObject({ offset: 1, shown: 4, total: 5 })
  })

  it("does not read a binary value", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    namespaceOf(setup).keys.set("binary", {
      name: "binary",
      value: Uint8Array.from([0xff, 0xfe]),
    })
    await expect(
      run(setup, "get_kv_value", {
        account_id: ACCOUNT_ID,
        namespace_id: KV_NAMESPACE_ID,
        key: "binary",
      }),
    ).rejects.toThrow("not UTF-8 text")
  })

  it("does not read a value larger than the download limit", async () => {
    const setup = await cloudflareSetup({ maxDownloadBytes: 2 })
    await setup.ready()
    await expect(
      run(setup, "get_kv_value", {
        account_id: ACCOUNT_ID,
        namespace_id: KV_NAMESPACE_ID,
        key: "greeting",
      }),
    ).rejects.toThrow("larger than 2 bytes")
  })

  it("asks before writing a value and shows the current value", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "put_kv_value", {
      account_id: ACCOUNT_ID,
      namespace_id: KV_NAMESPACE_ID,
      key: "config/app.json",
      value: '{"debug":false}',
    })
    expect(action.preview.title).toBe("Write this Workers KV value?")
    expect(fieldsOf(action)).toMatchObject({
      Namespace: KV_NAMESPACE_ID,
      Key: "config/app.json",
      Expiration: "none",
    })
    expect(fieldsOf(action).Current).toContain('{"debug":true}')
    expect(action.preview.body).toBe('{"debug":false}')
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(new TextDecoder().decode(namespaceOf(setup).keys.get("config/app.json")?.value)).toBe(
      '{"debug":false}',
    )
  })

  it("refuses to overwrite a key that has metadata", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    await expect(
      run(setup, "put_kv_value", {
        account_id: ACCOUNT_ID,
        namespace_id: KV_NAMESPACE_ID,
        key: "greeting",
        value: "new value",
      }),
    ).rejects.toThrow("cannot write metadata")
    expect(new TextDecoder().decode(namespaceOf(setup).keys.get("greeting")?.value)).toBe("hello")
  })

  it("asks before deleting a key and shows its metadata", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "delete_kv_value", {
      account_id: ACCOUNT_ID,
      namespace_id: KV_NAMESPACE_ID,
      key: "greeting",
    })
    expect(action.preview.title).toBe("Delete this Workers KV key?")
    expect(fieldsOf(action).Current).toContain("metadata")
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(namespaceOf(setup).keys.has("greeting")).toBe(false)
  })

  it("stops a delete when the value changed while waiting", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "delete_kv_value", {
      account_id: ACCOUNT_ID,
      namespace_id: KV_NAMESPACE_ID,
      key: "config/app.json",
    })
    const key = namespaceOf(setup).keys.get("config/app.json")
    if (key === undefined) throw new Error("no key")
    namespaceOf(setup).keys.set("config/app.json", {
      ...key,
      value: new TextEncoder().encode("changed"),
    })
    const failed = await approve(setup, action.id)
    expect(failed.status.state).toBe("failed")
    expect(failureOf(failed)).toContain("Workers KV key changed")
  })

  it("marks KV reads as allowed and writes as ask-first", async () => {
    const setup = await cloudflareSetup()
    for (const name of ["list_kv_namespaces", "list_kv_keys", "get_kv_value"]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "allow" })
      expect(tool?.readOnly).toBe(true)
      expect(tool?.description).toContain("outside data")
    }
    for (const name of ["put_kv_value", "delete_kv_value"]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "ask" })
      expect(tool?.exclusive).toBe("kv-write")
      expect(tool?.description).toContain("owner is asked first")
    }
    const put = setup.connector.tools.find((item) => item.name === "put_kv_value")
    expect(put?.description).toContain("cannot write metadata")
  })
})
