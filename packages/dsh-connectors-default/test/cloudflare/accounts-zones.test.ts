import { describe, expect, it } from "vitest"
import { ACCOUNT_ID, ACCOUNT_NAME, TOKEN, ZONE_ID, ZONE_NAME } from "../fakes/fake-cloudflare"
import { cloudflareSetup, resultOf, run } from "./support/setup"

const DATA = "outside data"

describe("Cloudflare accounts and zones", () => {
  it("lists accounts with their ids and names", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "list_accounts", {})
    const last = setup.fake.calls("/accounts").at(-1)
    expect(last?.query).toEqual({ page: "1", per_page: "20" })
    expect(reply.text).toContain(ACCOUNT_NAME)
    expect(reply.text).toContain(`id ${ACCOUNT_ID}`)
    expect(reply.text).toContain("[UNTRUSTED CONTENT")
    expect(resultOf(reply)).toEqual({
      accounts: [{ id: ACCOUNT_ID, name: ACCOUNT_NAME, type: "standard" }],
      page: 1,
      perPage: 20,
      totalCount: 1,
      totalPages: 1,
      count: 1,
    })
    expect(JSON.stringify(reply)).not.toContain(TOKEN)
  })

  it("lists zones with the filters the API knows", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "list_zones", {
      account_id: ACCOUNT_ID,
      name: ZONE_NAME,
      status: "active",
      page: 1,
      per_page: 10,
    })
    const [call] = setup.fake.calls("/zones")
    expect(call?.query).toEqual({
      "account.id": ACCOUNT_ID,
      name: ZONE_NAME,
      status: "active",
      page: "1",
      per_page: "10",
    })
    expect(reply.text).toContain(`${ZONE_NAME} · active`)
    expect(reply.text).toContain(`id ${ZONE_ID}`)
    expect(resultOf(reply)).toMatchObject({
      zones: [
        {
          id: ZONE_ID,
          name: ZONE_NAME,
          status: "active",
          account: { id: ACCOUNT_ID, name: ACCOUNT_NAME },
          plan: { id: "free", name: "Free" },
          nameServers: ["ns1.example.com", "ns2.example.com"],
          type: "full",
        },
      ],
      page: 1,
      perPage: 10,
      totalCount: 1,
    })
  })

  it("reads one zone", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "get_zone", { zone_id: ZONE_ID })
    expect(reply.text).toContain(`Name: ${ZONE_NAME}`)
    expect(reply.text).toContain(`Id: ${ZONE_ID}`)
    expect(resultOf(reply)).toMatchObject({ id: ZONE_ID, name: ZONE_NAME, status: "active" })
  })

  it("reads one zone setting and lists common setting ids", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "get_zone_setting", { zone_id: ZONE_ID, setting_id: "ssl" })
    expect(reply.text).toContain("Setting: ssl")
    expect(reply.text).toContain("Value: full")
    expect(resultOf(reply)).toMatchObject({ id: "ssl", value: "full", editable: true })
    const tool = setup.connector.tools.find((item) => item.name === "get_zone_setting")
    expect(tool?.description).toContain("always_use_https")
    expect(tool?.description).toContain("min_tls_version")
  })

  it("rejects a malformed account id before calling the API", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    await expect(run(setup, "list_zones", { account_id: "not-an-account" })).rejects.toThrow(
      "account_id",
    )
  })

  it("marks every read tool read-only, allowed and free of exclusive keys", async () => {
    const setup = await cloudflareSetup()
    const names = ["list_accounts", "list_zones", "get_zone", "get_zone_setting"]
    for (const name of names) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "allow" })
      expect(tool?.readOnly).toBe(true)
      expect(tool?.exclusive).toBeUndefined()
      expect(tool?.description).toContain(DATA)
    }
  })

  it("has no settings, events or panel", async () => {
    const setup = await cloudflareSetup()
    expect(setup.connector.settings).toBeUndefined()
    expect(setup.connector.events).toBeUndefined()
    expect(setup.connector.panel).toBeUndefined()
    expect(setup.connector.sessions).toEqual({ bot: "main" })
    expect(setup.connector.accounts).toEqual({ kind: "credential", provider: "cloudflare" })
  })
})
