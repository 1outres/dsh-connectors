import { describe, expect, it } from "vitest"
import { ACCOUNT_ID, D1_DATABASE_ID } from "../fakes/fake-cloudflare"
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

const databaseOf = (setup: CloudflareSetup) => {
  const database = setup.fake.d1.get(D1_DATABASE_ID)
  if (database === undefined) throw new Error("no D1 database")
  return database
}

describe("Cloudflare D1", () => {
  it("lists databases", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "list_d1_databases", {
      account_id: ACCOUNT_ID,
      name: "my",
      page: 1,
      per_page: 100,
    })
    const [call] = setup.fake.calls(`/accounts/${ACCOUNT_ID}/d1/database`)
    expect(call?.query).toEqual({ name: "my", page: "1", per_page: "100" })
    expect(reply.text).toContain("my-database")
    expect((resultOf(reply) as { databases: { uuid: string }[] }).databases[0]?.uuid).toBe(
      D1_DATABASE_ID,
    )
  })

  it("reads the schema from sqlite_master without asking", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "get_d1_schema", {
      account_id: ACCOUNT_ID,
      database_id: D1_DATABASE_ID,
    })
    expect(reply.text).toContain("table notes")
    expect(reply.text).toContain("CREATE TABLE notes")
    const result = resultOf(reply) as {
      objects: { type: string; name: string; sql: string | null }[]
    }
    expect(result.objects).toContainEqual({
      type: "table",
      name: "notes",
      table: "notes",
      sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)",
    })
  })

  it("asks before running SQL and shows the SQL in the body", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const sql = "INSERT INTO notes (body) VALUES ('second note')"
    const action = await ask(setup, "execute_d1_sql", {
      account_id: ACCOUNT_ID,
      database_id: D1_DATABASE_ID,
      sql,
    })
    expect(action.preview.title).toBe("Run this SQL on D1?")
    expect(fieldsOf(action)).toMatchObject({
      Database: `my-database (${D1_DATABASE_ID})`,
      Parameters: "none",
    })
    expect(fieldsOf(action).Note).toContain("no read-only mode")
    expect(action.preview.body).toBe(sql)
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    const rows = databaseOf(setup).db.prepare("SELECT body FROM notes ORDER BY id").all()
    expect(rows).toHaveLength(2)
    expect(rows[1]).toMatchObject({ body: "second note" })
  })

  it("asks before a SELECT too and passes parameters", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "execute_d1_sql", {
      account_id: ACCOUNT_ID,
      database_id: D1_DATABASE_ID,
      sql: "SELECT body FROM notes WHERE body = ?",
      params: ["first note"],
    })
    expect(action.preview.title).toBe("Run this SQL on D1?")
    expect(fieldsOf(action).Parameters).toBe("first note")
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(
      approved.status.state === "succeeded" ? approved.status.result : undefined,
    ).toMatchObject({
      results: [{ results: [{ body: "first note" }], success: true }],
    })
    expect(approved.status.state === "succeeded" ? approved.status.text : "").toContain(
      "Statement 1: ok",
    )
  })

  it("stops when the database changed while waiting for approval", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const action = await ask(setup, "execute_d1_sql", {
      account_id: ACCOUNT_ID,
      database_id: D1_DATABASE_ID,
      sql: "SELECT 1",
    })
    const database = databaseOf(setup)
    database.name = "renamed"
    const failed = await approve(setup, action.id)
    expect(failed.status.state).toBe("failed")
    expect(failureOf(failed)).toContain("D1 database changed")
  })

  it("marks D1 reads as allowed and SQL as ask-first", async () => {
    const setup = await cloudflareSetup()
    for (const name of ["list_d1_databases", "get_d1_schema"]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "allow" })
      expect(tool?.readOnly).toBe(true)
      expect(tool?.description).toContain("outside data")
    }
    const execute = setup.connector.tools.find((item) => item.name === "execute_d1_sql")
    expect(execute?.permission).toMatchObject({ default: "ask" })
    expect(execute?.exclusive).toBe("d1-write")
    expect(execute?.description).toContain("no read-only mode")
    expect(execute?.description).toContain("owner is asked first")
  })
})
