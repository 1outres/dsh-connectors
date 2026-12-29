import { describe, expect, it } from "vitest"
import { ACCOUNT_ID, TOKEN, WORKER_NAME } from "../fakes/fake-cloudflare"
import { approve, ask, cloudflareSetup, failureOf, fieldsOf, resultOf, run } from "./support/setup"

const WORKERS_PATH = `/accounts/${ACCOUNT_ID}/workers/workers`
const VERSIONS_PATH = `/accounts/${ACCOUNT_ID}/workers/workers/${WORKER_NAME}/versions`
const DEPLOYMENTS_PATH = `/accounts/${ACCOUNT_ID}/workers/scripts/${WORKER_NAME}/deployments`

const workerOf = (setup: Awaited<ReturnType<typeof cloudflareSetup>>) => {
  const worker = setup.fake.workers.get(WORKER_NAME)
  if (worker === undefined) throw new Error("no worker")
  return worker
}

const rejectedMessage = async (call: Promise<unknown>): Promise<string> => {
  try {
    await call
  } catch (error) {
    if (error instanceof Error) return error.message
    throw error
  }
  throw new Error("the call was expected to fail")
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

  it("lists Workers when errors and messages are null", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(WORKERS_PATH, {
      status: 200,
      body: JSON.stringify({
        success: true,
        errors: null,
        messages: null,
        result: [{ id: "worker-id", name: WORKER_NAME }],
      }),
    })
    const reply = await run(setup, "list_workers", { account_id: ACCOUNT_ID })
    expect(reply.text).toContain(WORKER_NAME)
    expect(resultOf(reply)).toMatchObject({
      workers: [{ id: "worker-id", name: WORKER_NAME }],
    })
  })

  it("lists Worker versions when errors and messages are null", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(VERSIONS_PATH, {
      status: 200,
      body: JSON.stringify({
        success: true,
        errors: null,
        messages: null,
        result: [{ id: "version-id", number: 1, created_on: "2024-01-01T00:00:00Z" }],
      }),
    })
    const reply = await run(setup, "list_worker_versions", {
      account_id: ACCOUNT_ID,
      worker: WORKER_NAME,
    })
    expect(reply.text).toContain("Version 1")
    expect(resultOf(reply)).toMatchObject({
      versions: [{ id: "version-id", number: 1, createdAt: "2024-01-01T00:00:00Z" }],
    })
  })

  it("fails a null error list when success is false", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(WORKERS_PATH, {
      status: 200,
      body: JSON.stringify({ success: false, errors: null, messages: null, result: null }),
    })
    await expect(run(setup, "list_workers", { account_id: ACCOUNT_ID })).rejects.toThrow(
      "Cloudflare reported an error (HTTP 200).",
    )
  })

  it("still requires code and message in an error entry", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    for (const [entry, field] of [
      [{ message: "Broken" }, "errors.0.code"],
      [{ code: 1000 }, "errors.0.message"],
    ] as const) {
      setup.fake.fail(WORKERS_PATH, {
        status: 200,
        body: JSON.stringify({
          success: false,
          errors: [entry],
          messages: null,
          result: null,
        }),
      })
      const message = await rejectedMessage(run(setup, "list_workers", { account_id: ACCOUNT_ID }))
      expect(message).toContain(`Cloudflare's answer to ${WORKERS_PATH} (HTTP 200)`)
      expect(message).toContain(field)
    }
  })

  it("names the missing success field in a 200 answer", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(WORKERS_PATH, {
      status: 200,
      body: JSON.stringify({ errors: [], messages: [], result: ["answer-secret"] }),
    })
    const message = await rejectedMessage(run(setup, "list_workers", { account_id: ACCOUNT_ID }))
    expect(message).toContain(`Cloudflare's answer to ${WORKERS_PATH} (HTTP 200)`)
    expect(message).toContain("success: ")
    expect(message).not.toContain("answer-secret")
  })

  it("reports a 200 answer that is not JSON without repeating its body", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(WORKERS_PATH, { status: 200, body: "not JSON answer-secret" })
    const message = await rejectedMessage(run(setup, "list_workers", { account_id: ACCOUNT_ID }))
    expect(message).toContain(`Cloudflare's answer to ${WORKERS_PATH} (HTTP 200)`)
    expect(message).toContain("it is not a JSON object")
    expect(message).not.toContain("answer-secret")
  })

  it("names the wrong result field in a 200 answer", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(WORKERS_PATH, {
      status: 200,
      body: JSON.stringify({
        success: true,
        errors: [],
        messages: [],
        result: [{ id: "answer-secret-id", name: 424242 }],
      }),
    })
    const message = await rejectedMessage(run(setup, "list_workers", { account_id: ACCOUNT_ID }))
    expect(message).toContain(`Cloudflare's answer to ${WORKERS_PATH} (HTTP 200)`)
    expect(message).toContain("result.0.name")
    expect(message).not.toContain("answer-secret-id")
    expect(message).not.toContain("424242")
  })

  it("names the wrong page field in a 200 answer", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(WORKERS_PATH, {
      status: 200,
      body: JSON.stringify({
        success: true,
        errors: [],
        messages: [],
        result: [],
        result_info: { page: "answer-secret-page" },
      }),
    })
    const message = await rejectedMessage(run(setup, "list_workers", { account_id: ACCOUNT_ID }))
    expect(message).toContain(`Cloudflare's answer to ${WORKERS_PATH} (HTTP 200)`)
    expect(message).toContain("result_info.page")
    expect(message).not.toContain("answer-secret-page")
  })

  it("names the called path when a deployment answer has the wrong shape", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(DEPLOYMENTS_PATH, {
      status: 200,
      body: JSON.stringify({
        success: true,
        errors: [],
        messages: [],
        result: { deployments: [{ id: "answer-secret-id" }] },
      }),
    })
    const message = await rejectedMessage(
      run(setup, "list_worker_deployments", {
        account_id: ACCOUNT_ID,
        worker: WORKER_NAME,
      }),
    )
    expect(message).toContain(`Cloudflare's answer to ${DEPLOYMENTS_PATH} (HTTP 200)`)
    expect(message).toContain("result.deployments.0.created_on")
    expect(message).not.toContain("answer-secret-id")
  })

  it("still reports a 403 answer as a refusal", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    setup.fake.fail(WORKERS_PATH, {
      status: 403,
      body: JSON.stringify({
        success: false,
        errors: [{ code: 10000, message: "Authentication error" }],
        messages: null,
        result: null,
      }),
    })
    await expect(run(setup, "list_workers", { account_id: ACCOUNT_ID })).rejects.toThrow(
      "Cloudflare refused this (HTTP 403: [10000] Authentication error). The token may lack the permission this needs, or the resource may be outside the token's scope.",
    )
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
