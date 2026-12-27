import { describe, expect, it } from "vitest"
import { TOKEN, ZONE_ID, ZONE_NAME } from "../fakes/fake-cloudflare"
import {
  approve,
  ask,
  type CloudflareSetup,
  cloudflareSetup,
  failureOf,
  fieldsOf,
  run,
} from "./support/setup"

const recordOf = async (setup: CloudflareSetup) => {
  const record = [...setup.fake.dns.values()].find((item) => item.name === `www.${ZONE_NAME}`)
  if (record === undefined) throw new Error("no web record")
  return record
}

describe("Cloudflare DNS records", () => {
  it("lists records and passes every filter to the API", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "list_dns_records", {
      zone_id: ZONE_ID,
      type: "A",
      name: `www.${ZONE_NAME}`,
      content: "192.0.2.10",
      proxied: false,
      comment: "web",
      page: 1,
      per_page: 10,
      order: "name",
      direction: "asc",
    })
    const [call] = setup.fake.calls(`/zones/${ZONE_ID}/dns_records`)
    expect(call?.query).toEqual({
      type: "A",
      name: `www.${ZONE_NAME}`,
      content: "192.0.2.10",
      proxied: "false",
      comment: "web",
      order: "name",
      direction: "asc",
      page: "1",
      per_page: "10",
    })
    expect(reply.text).toContain(`A www.${ZONE_NAME}`)
    expect(reply.text).toContain("192.0.2.10")
    const result = (reply.data as { result: { records: { content: string }[] } }).result
    expect(result.records.map((record) => record.content)).toEqual(["192.0.2.10"])
  })

  it("reads one record", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const record = await recordOf(setup)
    const reply = await run(setup, "get_dns_record", { zone_id: ZONE_ID, record_id: record.id })
    expect(reply.text).toContain(`Id: ${record.id}`)
    expect(reply.text).toContain(`Name: www.${ZONE_NAME}`)
    expect((reply.data as { result: Record<string, unknown> }).result).toMatchObject({
      id: record.id,
      type: "A",
      name: `www.${ZONE_NAME}`,
      content: "192.0.2.10",
    })
  })

  it("asks before creating a record and shows the existing records", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "create_dns_record", {
      zone_id: ZONE_ID,
      type: "A",
      name: `api.${ZONE_NAME}`,
      content: "192.0.2.20",
      ttl: 300,
      proxied: false,
      comment: "api",
    })
    expect(action.preview.title).toBe("Create this DNS record?")
    expect(fieldsOf(action)).toMatchObject({
      Zone: ZONE_NAME,
      Type: "A",
      Name: `api.${ZONE_NAME}`,
      Content: "192.0.2.20",
      TTL: "300",
      Proxy: "DNS only",
      "Existing records": "none",
    })
    expect(JSON.stringify(action)).not.toContain(TOKEN)
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    const created = [...setup.fake.dns.values()].find(
      (record) => record.name === `api.${ZONE_NAME}`,
    )
    expect(created).toMatchObject({ type: "A", content: "192.0.2.20", ttl: 300, proxied: false })
  })

  it("asks before changing a record and shows old and new values", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const record = await recordOf(setup)
    const action = await ask(setup, "update_dns_record", {
      zone_id: ZONE_ID,
      record_id: record.id,
      content: "192.0.2.30",
      proxied: true,
    })
    expect(action.preview.title).toBe("Change this DNS record?")
    expect(fieldsOf(action)).toMatchObject({
      Zone: ZONE_NAME,
      Record: record.id,
      Content: "192.0.2.10 → 192.0.2.30",
      Proxy: "DNS only → proxied",
    })
    expect(fieldsOf(action).Note).toContain("through Cloudflare")
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(setup.fake.dns.get(record.id)).toMatchObject({ content: "192.0.2.30", proxied: true })
  })

  it("stops an update when the record changed while waiting for approval", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const record = await recordOf(setup)
    const action = await ask(setup, "update_dns_record", {
      zone_id: ZONE_ID,
      record_id: record.id,
      content: "192.0.2.40",
    })
    const current = setup.fake.dns.get(record.id)
    if (current === undefined) throw new Error("no record")
    setup.fake.dns.set(record.id, { ...current, content: "192.0.2.50" })
    const failed = await approve(setup, action.id)
    expect(failed.status.state).toBe("failed")
    expect(failureOf(failed)).toContain("changed since it was shown for approval")
    expect(setup.fake.dns.get(record.id)?.content).toBe("192.0.2.50")
  })

  it("asks before deleting a record", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const record = await recordOf(setup)
    const action = await ask(setup, "delete_dns_record", { zone_id: ZONE_ID, record_id: record.id })
    expect(action.preview.title).toBe("Delete this DNS record?")
    expect(fieldsOf(action)).toMatchObject({
      Zone: ZONE_NAME,
      Record: record.id,
      Type: "A",
      Name: `www.${ZONE_NAME}`,
      Content: "192.0.2.10",
    })
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(setup.fake.dns.has(record.id)).toBe(false)
  })

  it("marks DNS reads as allowed and reads-only, and writes as ask-first", async () => {
    const setup = await cloudflareSetup()
    for (const name of ["list_dns_records", "get_dns_record"]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "allow" })
      expect(tool?.readOnly).toBe(true)
    }
    for (const name of ["create_dns_record", "update_dns_record", "delete_dns_record"]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "ask" })
      expect(tool?.readOnly).toBeUndefined()
      expect(tool?.exclusive).toBe("dns-write")
      expect(tool?.description).toContain("owner is asked first")
      expect(tool?.description).toContain("outside data")
    }
  })
})
