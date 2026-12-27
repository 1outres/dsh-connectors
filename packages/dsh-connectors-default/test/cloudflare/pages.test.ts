import { describe, expect, it } from "vitest"
import type { FakeCloudflarePagesDeployment } from "../fakes/fake-cloudflare"
import { ACCOUNT_ID, PAGES_PROJECT, TOKEN } from "../fakes/fake-cloudflare"
import {
  approve,
  ask,
  type CloudflareSetup,
  cloudflareSetup,
  failureOf,
  fieldsOf,
  run,
} from "./support/setup"

const projectOf = (setup: CloudflareSetup) => {
  const project = setup.fake.pages.get(PAGES_PROJECT)
  if (project === undefined) throw new Error("no Pages project")
  return project
}

const productionOf = (setup: CloudflareSetup) => {
  const project = projectOf(setup)
  const id = project.canonical_deployment
  const deployment = id === undefined ? undefined : project.deployments.get(id)
  if (deployment === undefined) throw new Error("no production deployment")
  return deployment
}

const addProduction = (setup: CloudflareSetup, commit: string) => {
  const project = projectOf(setup)
  const base = productionOf(setup)
  const id = setup.fake.uuid()
  const next: FakeCloudflarePagesDeployment = {
    ...base,
    id,
    created_on: "2024-04-01T00:00:00Z",
    latest_stage: {
      name: "deploy",
      status: "success",
      started_on: "2024-04-01T00:00:00Z",
      ended_on: "2024-04-01T00:01:00Z",
    },
    deployment_trigger: {
      ...base.deployment_trigger,
      metadata: {
        ...base.deployment_trigger?.metadata,
        commit_hash: commit,
        commit_message: `Commit ${commit}`,
      },
    },
  }
  project.deployments.set(id, next)
  project.canonical_deployment = id
  project.latest_deployment = id
  return next
}

describe("Cloudflare Pages", () => {
  it("lists and reads Pages projects without their environment variables or analytics tokens", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const list = await run(setup, "list_pages_projects", { account_id: ACCOUNT_ID })
    const [call] = setup.fake.calls(`/accounts/${ACCOUNT_ID}/pages/projects`)
    expect(call?.query).toEqual({ page: "1", per_page: "10" })
    expect(list.text).toContain(PAGES_PROJECT)
    expect(JSON.stringify(list)).not.toContain("hidden-env-secret")
    expect(JSON.stringify(list)).not.toContain("hidden-analytics-token")
    const project = await run(setup, "get_pages_project", {
      account_id: ACCOUNT_ID,
      project_name: PAGES_PROJECT,
    })
    expect(project.text).toContain("Production branch: main")
    expect(project.text).toContain("Build command: npm run build")
    expect(JSON.stringify(project)).not.toContain("hidden-env-secret")
    expect(JSON.stringify(project)).not.toContain("hidden-analytics-token")
  })

  it("lists deployments and reads the logs with offset and limit", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const deployment = productionOf(setup)
    const list = await run(setup, "list_pages_deployments", {
      account_id: ACCOUNT_ID,
      project_name: PAGES_PROJECT,
      env: "production",
    })
    const [listCall] = setup.fake.calls(
      `/accounts/${ACCOUNT_ID}/pages/projects/${PAGES_PROJECT}/deployments`,
    )
    expect(listCall?.query).toEqual({ env: "production", page: "1", per_page: "20" })
    expect(list.text).toContain(deployment.id)
    expect(JSON.stringify(list)).not.toContain("hidden-env-secret")
    expect(JSON.stringify(list)).not.toContain("hidden-analytics-token")
    const logs = await run(setup, "get_pages_deployment_logs", {
      account_id: ACCOUNT_ID,
      project_name: PAGES_PROJECT,
      deployment_id: deployment.id,
      offset: 1,
      limit: 1,
    })
    expect(logs.text).toContain("Finished")
    expect(logs.text).not.toContain("Cloning repository")
    expect(logs.text).toContain("Shown lines 2-2 of 2.")
    expect((logs.data as { result: { lines: { line: string }[] } }).result.lines).toEqual([
      { line: "Finished", ts: "2024-01-02T00:01:00Z" },
    ])
  })

  it("asks before retrying a preview deployment without a production warning", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const project = projectOf(setup)
    const target = [...project.deployments.values()].find((item) => item.environment === "preview")
    if (target === undefined) throw new Error("no preview deployment")
    const action = await ask(setup, "retry_pages_deployment", {
      account_id: ACCOUNT_ID,
      project_name: PAGES_PROJECT,
      deployment_id: target.id,
    })
    expect(action.preview.title).toBe("Retry this Pages deployment?")
    expect(fieldsOf(action)).toMatchObject({
      Project: PAGES_PROJECT,
      Retry: expect.stringContaining(target.id) as string,
    })
    expect(fieldsOf(action).Note).toBeUndefined()
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(
      [...project.deployments.values()].filter((item) => item.environment === "preview").length,
    ).toBe(2)
  })

  it("asks before retrying production with a warning and stops if production changed", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const target = productionOf(setup)
    const action = await ask(setup, "retry_pages_deployment", {
      account_id: ACCOUNT_ID,
      project_name: PAGES_PROJECT,
      deployment_id: target.id,
    })
    expect(fieldsOf(action).Note).toContain("live site")
    expect(JSON.stringify(action)).not.toContain(TOKEN)
    addProduction(setup, "while-waiting")
    const failed = await approve(setup, action.id)
    expect(failed.status.state).toBe("failed")
    expect(failureOf(failed)).toContain("production Pages deployment changed")
  })

  it("asks before rolling production back and shows the before and after", async () => {
    const setup = await cloudflareSetup()
    await setup.ready()
    const project = projectOf(setup)
    const oldId = project.canonical_deployment
    if (oldId === undefined) throw new Error("no production deployment")
    const old = project.deployments.get(oldId)
    if (old === undefined) throw new Error("no old deployment")
    const latest = addProduction(setup, "newer")
    const action = await ask(setup, "rollback_pages_deployment", {
      account_id: ACCOUNT_ID,
      project_name: PAGES_PROJECT,
      deployment_id: old.id,
    })
    expect(action.preview.title).toBe("Roll back production to this deployment?")
    expect(fieldsOf(action)).toMatchObject({
      Project: PAGES_PROJECT,
      From: expect.stringContaining(latest.id) as string,
      To: expect.stringContaining(old.id) as string,
    })
    const approved = await approve(setup, action.id)
    expect(approved.status.state).toBe("succeeded")
    expect(project.canonical_deployment).toBe(old.id)
  })

  it("marks Pages reads as allowed and the writes as ask-first", async () => {
    const setup = await cloudflareSetup()
    for (const name of [
      "list_pages_projects",
      "get_pages_project",
      "list_pages_deployments",
      "get_pages_deployment_logs",
    ]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "allow" })
      expect(tool?.readOnly).toBe(true)
      expect(tool?.description).toContain("outside data")
    }
    for (const name of ["retry_pages_deployment", "rollback_pages_deployment"]) {
      const tool = setup.connector.tools.find((item) => item.name === name)
      expect(tool?.permission).toMatchObject({ default: "ask" })
      expect(tool?.readOnly).toBeUndefined()
      expect(tool?.exclusive).toBe("pages-deploy")
      expect(tool?.description).toContain("owner is asked first")
    }
  })
})
