import { describe, expect, it } from "vitest"
import { ACCOUNT_ID, TOKEN, WORKER_NAME } from "../fakes/fake-cloudflare"
import { approve, ask, cloudflareSetup, failureOf, fieldsOf, run } from "./support/setup"

const workerOf = (setup: Awaited<ReturnType<typeof cloudflareSetup>>) => {
  const worker = setup.fake.workers.get(WORKER_NAME)
  if (worker === undefined) throw new Error("no worker")
  return worker
}

describe("Cloudflare Workers", () => {
  it("lists Workers with the order and page the caller gives", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "list_workers", {
      account_id: ACCOUNT_ID,
      page: 1,
      per_page: 10,
      order_by: "name",
      order: "asc",
    })
    const [call] = setup.fake.calls(`/accounts/${ACCOUNT_ID}/workers/workers`)
    expect(call?.query).toEqual({ page: "1", per_page: "10", order_by: "name", order: "asc" })
    expect(reply.text).toContain(WORKER_NAME)
    expect(
      (reply.data as { result: { workers: { name: string }[] } }).result.workers[0]?.name,
    ).toBe(WORKER_NAME)
  })

  it("reads a Worker and the bindings of its latest uploaded version", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const worker = workerOf(setup)
    const version = worker.versions[0]
    if (version === undefined) throw new Error("no version")
    const reply = await run(setup, "get_worker", { account_id: ACCOUNT_ID, worker: WORKER_NAME })
    expect(reply.text).toContain(`Name: ${WORKER_NAME}`)
    expect(reply.text).toContain("Latest uploaded version:")
    expect(reply.text).toContain("Binding: KV (kv_namespace)")
    expect(reply.text).toContain("Compatibility date: 2025-01-01")
    expect(
      (reply.data as { result: { version: { id: string; bindings: unknown[] } } }).result.version,
    ).toMatchObject({
      id: version.id,
      bindings: [{ name: "KV", type: "kv_namespace" }],
    })
  })

  it("lists Worker versions without script code", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "list_worker_versions", {
      account_id: ACCOUNT_ID,
      worker: WORKER_NAME,
    })
    expect(reply.text).toContain("Version 1")
    expect(JSON.stringify(reply)).not.toContain("content_base64")
    expect((reply.data as { result: { versions: unknown[] } }).result.versions).toHaveLength(1)
  })

  it("lists Worker deployments", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const reply = await run(setup, "list_worker_deployments", {
      account_id: ACCOUNT_ID,
      worker: WORKER_NAME,
      since: "2024-01-01T00:00:00Z",
    })
    const [call] = setup.fake.calls(
      `/accounts/${ACCOUNT_ID}/workers/scripts/${WORKER_NAME}/deployments`,
    )
    expect(call?.query).toEqual({ since: "2024-01-01T00:00:00Z", page: "1", per_page: "20" })
    expect(reply.text).toContain("Deployment")
    expect((reply.data as { result: { deployments: unknown[] } }).result.deployments).toHaveLength(
      1,
    )
  })

  it("asks before deploying a version and shows the current and new traffic", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const worker = workerOf(setup)
    const current = worker.versions[0]
    if (current === undefined) throw new Error("no version")
    const nextId = setup.fake.uuid()
    worker.versions.push({
      id: nextId,
      number: 2,
      created_on: "2024-02-01T00:00:00Z",
      annotations: { "workers/message": "Second version" },
      compatibility_date: "2025-01-01",
      bindings: [],
    })
    const action = await ask(setup, "deploy_worker_version", {
      account_id: ACCOUNT_ID,
      worker: WORKER_NAME,
      version_id: nextId,
      message: "Ship the second version",
    })
    expect(action.preview.title).toBe("Deploy this Worker version?")
    expect(fieldsOf(action)).toMatchObject({
      Worker: WORKER_NAME,
      Version: `2 (${nextId})`,
      Current: `${current.id} (100%)`,
      "New traffic": `${nextId} (100%)`,
      Message: "Ship the second version",
    })
    expect(JSON.stringify(action)).not.toContain(TOKEN)
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(setup.fake.workers.get(WORKER_NAME)?.deployments[0]?.versions).toEqual([
      { version_id: nextId, percentage: 100 },
    ])
  })

  it("stops a deployment when the latest deployment changed while waiting", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const worker = workerOf(setup)
    const current = worker.versions[0]
    if (current === undefined) throw new Error("no version")
    const nextId = setup.fake.uuid()
    worker.versions.push({
      id: nextId,
      number: 2,
      created_on: "2024-02-01T00:00:00Z",
      bindings: [],
    })
    const action = await ask(setup, "deploy_worker_version", {
      account_id: ACCOUNT_ID,
      worker: WORKER_NAME,
      version_id: nextId,
    })
    worker.deployments.unshift({
      id: setup.fake.uuid(),
      created_on: "2024-03-01T00:00:00Z",
      versions: [{ version_id: current.id, percentage: 100 }],
    })
    const failed = await approve(setup, action.id)
    expect(failed.status.state).toBe("failed")
    expect(failureOf(failed)).toContain("latest Worker deployment changed")
  })

  it("marks Worker reads as allowed and the deploy as ask-first", async () => {
    const setup = await cloudflareSetup()
    for (const name of [
      "list_workers",
      "get_worker",
      "list_worker_versions",
      "list_worker_deployments",
    ]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "allow" })
      expect(tool?.readOnly).toBe(true)
      expect(tool?.description).toContain("outside data")
    }
    const deploy = setup.connector.tools.find((item) => item.name === "deploy_worker_version")
    expect(deploy?.permission).toMatchObject({ default: "ask" })
    expect(deploy?.readOnly).toBeUndefined()
    expect(deploy?.exclusive).toBe("worker-deploy")
    expect(deploy?.description).toContain("owner is asked first")
  })
})
