import type { Context } from "@deepseek-ai/cordis"
import { describe, expect, it, vi } from "vitest"
import { type ConnectorHub, connectorTools, defineConnector, HUB_SERVICE } from "../src/contract"
import type { HostToolAgent } from "../src/host/agent-tools"
import type { CONNECTORS_DOMAIN } from "../src/host/domain"
import { apply, inject, name } from "../src/index"
import { emptyValues } from "./support/hub"
import { memoryFacility } from "./support/storage-facility"

type WorkspaceRecord =
  | {
      readonly id: string
      readonly title: string
      readonly path: string
      readonly sessionIds: readonly string[]
    }
  | {
      readonly id: string
      readonly title: string
      readonly defaultEnvironmentId: string
      readonly sessionIds: readonly string[]
    }

function hostContext(options: {
  readonly workspaces: readonly WorkspaceRecord[]
  readonly agents: readonly unknown[]
  readonly environments?: { mainDirectory(id: string): string }
}) {
  const facility = memoryFacility()
  const provided = new Map<string, unknown>()
  const disposers: (() => unknown)[] = []
  const listeners = new Map<string, ((payload: unknown) => void)[]>()
  const logs: string[] = []
  const included: {
    get(name: string, scope?: unknown): unknown
    getAll(scope?: unknown): readonly { name: string }[]
  }[] = []
  const selectedAgents = new Map<string, unknown>()
  for (const agent of options.agents) selectedAgents.set((agent as { id: string }).id, agent)
  let workspaces = [...options.workspaces]
  const services = new Map<string, unknown>([
    [
      "workspaceRegistry",
      {
        list: () => workspaces,
        ...(options.environments === undefined ? {} : { environments: options.environments }),
      },
    ],
    [
      "workingDirectory",
      {
        host: (session: { readonly executionHost?: string }) =>
          session.executionHost === undefined
            ? undefined
            : { id: session.executionHost, cwd: `/srv/${session.executionHost}` },
      },
    ],
    [
      "agents",
      {
        list: () => [...selectedAgents.values()],
        get: (id: string) => selectedAgents.get(id),
      },
    ],
    [
      "tools",
      {
        include(registry: (typeof included)[number]) {
          included.push(registry)
          return () => {
            const index = included.indexOf(registry)
            if (index >= 0) included.splice(index, 1)
          }
        },
      },
    ],
  ])
  const base = {
    storageDomain: {
      open: (spec: typeof CONNECTORS_DOMAIN) => facility.open(spec),
    },
    effect(setup: () => unknown) {
      const disposer = setup()
      if (typeof disposer === "function") disposers.push(disposer as () => unknown)
      return disposer
    },
    provide(serviceName: string, value: unknown) {
      provided.set(serviceName, value)
    },
    inject(names: readonly string[], callback: (context: unknown) => void) {
      if (!names.every((serviceName) => services.has(serviceName))) return undefined
      const scoped: Record<string, unknown> = {}
      for (const serviceName of names) scoped[serviceName] = services.get(serviceName)
      callback(Object.assign(Object.create(null), base, scoped))
      return undefined
    },
    on(event: string, listener: (payload: unknown) => void) {
      const set = listeners.get(event) ?? []
      set.push(listener)
      listeners.set(event, set)
      return () => {
        const index = set.indexOf(listener)
        if (index >= 0) set.splice(index, 1)
      }
    },
    logger: {
      info(message: string) {
        logs.push(message)
      },
      warn(message: string) {
        logs.push(message)
      },
    },
  }
  const ctx = base as unknown as Context
  return {
    ctx,
    provided,
    disposers,
    included,
    logs,
    emit(event: string, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload)
    },
    removeWorkspace(id: string) {
      workspaces = workspaces.filter((workspace) => workspace.id !== id)
    },
  }
}

describe("the connector-hub row wiring", () => {
  it("registers the workspace target kind and mounts its Host tools", async () => {
    expect(name).toBe("connector-hub")
    expect(inject).toEqual(["storageDomain"])
    const workspace = {
      id: "w1",
      title: "Project",
      path: "/src/project",
      sessionIds: ["s1"],
    }
    const agent = {
      id: "s1",
      session: { header: {} },
      model: { current: () => ({ provider: "p", model: "m" }) },
    }
    const host = hostContext({ workspaces: [workspace], agents: [agent] })
    await apply(host.ctx)
    const hub = host.provided.get(HUB_SERVICE) as ConnectorHub | undefined
    expect(hub).toBeDefined()
    if (hub === undefined) return
    expect(hub.targets()).toEqual([{ kind: "workspace", id: "w1", title: "Project" }])
    expect(hub.sources().map((source) => source.id)).toEqual(["catalog", "mcp"])
    const definition = defineConnector({
      id: "wiki",
      name: { en: "Wiki" },
      description: { en: "A wiki." },
      icon: { kind: "builtin", name: "book" },
      tools: [
        connectorTools<unknown, undefined>().tool({
          name: "search",
          description: "Search the wiki.",
          parameters: { query: { type: "string", required: true } },
          permission: { default: "allow" },
          preview: () => ({ title: "Search", fields: [] }),
          execute: async (args) => ({ text: `found ${args.query}` }),
        }),
      ],
    })
    hub.registerConnector(definition)
    const added = await hub.entries.add({
      source: { id: "catalog", input: { connector: "wiki" } },
      scope: { kind: "global" },
      base: emptyValues(),
      initially: { workspace: true },
    })
    expect(added.ok).toBe(true)
    await vi.waitFor(() => {
      const registry = host.included[0]
      expect(registry?.getAll().map((tool) => tool.name)).toEqual(["wiki_search"])
    })
    const registry = host.included[0]
    if (registry === undefined) throw new Error("not included")
    const tools = registry.getAll()
    const definitionOf = tools.find((tool) => tool.name === "wiki_search") as unknown as {
      execute(args: unknown, exec: unknown): Promise<{ text: string }>
    }
    expect(
      await definitionOf.execute(
        { query: "x" },
        { agent, callId: "c1", signal: new AbortController().signal },
      ),
    ).toEqual({ text: "found x" })
    await vi.waitFor(() => {
      expect(registry.getAll(agent as HostToolAgent)).toHaveLength(1)
    })
    host.removeWorkspace("w1")
    host.emit("domain/changed", { domain: "workspace" })
    await vi.waitFor(() => {
      expect(hub.targets()).toEqual([])
    })
    expect(host.logs).toEqual([])
    for (const dispose of [...host.disposers].reverse()) await dispose()
  })

  it("reads a Workspace's directory from its environment since DSH 0.4", async () => {
    const workspace = {
      id: "w1",
      title: "Project",
      defaultEnvironmentId: "e1",
      sessionIds: ["s1"],
    }
    const agent = {
      id: "s1",
      session: { header: {} },
      model: { current: () => ({ provider: "p", model: "m" }) },
    }
    const host = hostContext({
      workspaces: [workspace],
      environments: { mainDirectory: (id) => `/environments/${id}` },
      agents: [agent],
    })
    await apply(host.ctx)
    const hub = host.provided.get(HUB_SERVICE) as ConnectorHub | undefined
    if (hub === undefined) throw new Error("the hub is missing")
    expect(hub.targets()).toEqual([{ kind: "workspace", id: "w1", title: "Project" }])
    expect(await callRootTool(host, hub, agent)).toEqual({ text: "/environments/e1" })
    for (const dispose of [...host.disposers].reverse()) await dispose()
  })

  it("refuses a Workspace capability for a session whose Agent runs on an execution host", async () => {
    const workspace = {
      id: "w1",
      title: "Project",
      path: "/src/project",
      sessionIds: ["s1"],
    }
    const agent = {
      id: "s1",
      session: { header: {}, executionHost: "build" },
      model: { current: () => ({ provider: "p", model: "m" }) },
    }
    const host = hostContext({ workspaces: [workspace], agents: [agent] })
    await apply(host.ctx)
    const hub = host.provided.get(HUB_SERVICE) as ConnectorHub | undefined
    if (hub === undefined) throw new Error("the hub is missing")
    await expect(callRootTool(host, hub, agent)).rejects.toThrow(
      'the session "s1" runs its tools on the execution host "build", so it cannot use the Workspace capability "files.read" on this machine',
    )
    for (const dispose of [...host.disposers].reverse()) await dispose()
  })
})

async function callRootTool(
  host: ReturnType<typeof hostContext>,
  hub: ConnectorHub,
  agent: { readonly id: string },
): Promise<unknown> {
  hub.registerConnector(
    defineConnector({
      id: "files",
      name: { en: "Files" },
      description: { en: "Files." },
      icon: { kind: "builtin", name: "folder" },
      tools: [
        connectorTools<unknown, undefined>().tool({
          name: "root",
          description: "Read the workspace root.",
          parameters: { query: { type: "string", required: true } },
          permission: { default: "allow" },
          requires: ["files.read"],
          preview: () => ({ title: "Root", fields: [] }),
          execute: async (_args, run) => ({ text: run.capability("files.read").root }),
        }),
      ],
    }),
  )
  const added = await hub.entries.add({
    source: { id: "catalog", input: { connector: "files" } },
    scope: { kind: "global" },
    base: emptyValues(),
    initially: { workspace: true },
  })
  if (!added.ok) throw new Error("the entry was not added")
  let tool: unknown
  await vi.waitFor(() => {
    tool = host.included[0]?.getAll().find((candidate) => candidate.name === "files_root")
    expect(tool).toBeDefined()
  })
  const execute = (tool as { execute(args: unknown, exec: unknown): Promise<unknown> }).execute
  return execute({ query: "x" }, { agent, callId: "c1", signal: new AbortController().signal })
}
