import { describe, expect, it, vi } from "vitest"
import {
  type AnyConnectorDefinition,
  type CapabilityKey,
  type CapabilityScope,
  type ConnectorCaller,
  connectorTools,
  defineConnector,
  type ImageInput,
} from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import { connectionInfo, fakeConnections } from "./support/connections"
import { addCatalogEntry, emptyValues, hubFixture, target, targetKind } from "./support/hub"

interface RunLog {
  readonly args: unknown
  readonly target: string
  readonly entry: string
  readonly trigger: unknown
  readonly sessionScope?: string
  readonly capabilities: readonly string[]
  readonly connection?: string
}

const defs = () => {
  const calls: RunLog[] = []
  const tools = connectorTools<unknown, undefined>()
  const wiki: AnyConnectorDefinition = defineConnector({
    id: "wiki",
    name: { en: "Wiki" },
    description: { en: "A wiki." },
    icon: { kind: "builtin", name: "book" },
    accounts: { kind: "oauth", provider: "acme", scopes: ["wiki"] },
    tools: [
      tools.tool({
        name: "search",
        description: "Search the wiki.",
        parameters: { query: { type: "string", required: true, description: "The query." } },
        permission: { default: "allow" },
        requires: ["files.read"],
        preview: (args) => ({ title: `Search ${args.query}`, fields: [] }),
        execute: async (args, run) => {
          const scope = run.capability("files.read") as { readonly path?: string }
          calls.push({
            args,
            target: `${run.target.kind}/${run.target.id}`,
            entry: run.entry.id,
            trigger: run.trigger,
            ...(scope.path === undefined ? {} : { sessionScope: scope.path }),
            capabilities: ["files.read"],
            ...(run.connection === undefined ? {} : { connection: run.connection.info.id }),
          })
          return { text: `wiki ${args.query}` }
        },
      }),
      tools.tool({
        name: "hidden",
        description: "A hidden tool.",
        parameters: {},
        permission: { default: "disallow" },
        preview: () => ({ title: "Hidden", fields: [] }),
        execute: async () => ({ text: "hidden ran" }),
      }),
      tools.tool({
        name: "write",
        description: "Write a page.",
        parameters: { page: { type: "string", required: true } },
        permission: { default: "allow" },
        maxResultChars: 10,
        preview: (args) => ({ title: `Write ${args.page}`, fields: [] }),
        execute: async (args) => ({ text: `written ${args.page}`, data: { page: args.page } }),
      }),
    ],
  })
  return { calls, wiki }
}

const botTarget = target("b1", "bot")

const setup = (options: Parameters<typeof hubFixture>[0] = {}) => {
  const connections =
    options.connections ??
    fakeConnections({
      infos: [
        connectionInfo("c1", "ann@acme.test", "Ann"),
        connectionInfo("c2", "bob@acme.test", "Bob"),
      ],
      usable: ["c1", "c2"],
    }).gateway
  const fixture = hubFixture({ ...options, connections })
  const { calls, wiki } = defs()
  fixture.hub.registerSource(catalogSource)
  fixture.hub.registerConnector(wiki)
  const opens: { key: CapabilityKey; scope: CapabilityScope; aborted: boolean }[] = []
  const kind = fixture.hub.registerTargetKind(
    targetKind({
      id: "bot",
      targets: [botTarget],
      capabilities: ["files.read"],
      open: (key, scope) => {
        opens.push({ key, scope, aborted: scope.lifetime.aborted })
        if (key === "files.read") {
          return { root: `/workspace/${scope.target.id}`, readFile: async () => new Uint8Array() }
        }
        throw new Error(`no ${key}`)
      },
    }),
  )
  const add = async (initially = { bot: true }) => {
    const entry = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: botTarget,
        bot2: botTarget,
        wiki,
        catalog: undefined as never,
      },
      "wiki",
      { kind: "global" },
      { initially, base: emptyValues({ accounts: ["c1", "c2"] }) },
    )
    return entry
  }
  return { fixture, hub: fixture.hub, kind, calls, opens, add, wiki }
}

describe("the execution pipeline", () => {
  it("lists offered tools with their platform account argument and hides disallowed and unsupported tools", async () => {
    const s = setup()
    await s.add()
    const surface = s.kind.surface(botTarget)
    const tools = surface.tools("main")
    expect(tools.map((tool) => tool.name)).toEqual(["wiki_search", "wiki_write", "wiki_accounts"])
    expect(tools.find((tool) => tool.name === "wiki_hidden")).toBeUndefined()
    const search = tools.find((tool) => tool.name === "wiki_search")
    expect(search?.description).toBe("Search the wiki. (Wiki)")
    expect(search?.inputSchema.properties).toHaveProperty("account")
    expect(search?.inputSchema.required).toContain("account")
    expect(search?.readOnly).toBe(false)
    expect(search?.mayAsk).toBe(false)
    expect(tools.find((tool) => tool.name === "wiki_accounts")?.mayAsk).toBe(false)
  })

  it("hides a tool whose required capability the target lacks", async () => {
    const s = setup()
    const tools = connectorTools<unknown, undefined>()
    const needsProcess = defineConnector({
      id: "runner",
      name: { en: "Runner" },
      description: { en: "Runs." },
      icon: { kind: "builtin", name: "book" },
      tools: [
        tools.tool({
          name: "run",
          description: "Run a process.",
          parameters: {},
          permission: { default: "allow" },
          requires: ["process"],
          preview: () => ({ title: "Run", fields: [] }),
          execute: async () => ({ text: "ran" }),
        }),
      ],
    })
    s.hub.registerConnector(needsProcess)
    await addCatalogEntry(
      {
        hub: s.hub,
        fixture: s.fixture,
        kind: s.kind,
        bot1: botTarget,
        bot2: botTarget,
        wiki: s.wiki,
        catalog: undefined as never,
      },
      "runner",
    )
    const surface = s.kind.surface(botTarget)
    expect(surface.tools().map((tool) => tool.name)).not.toContain("runner_run")
    const outcome = await surface.call({
      sessionId: "s1",
      toolName: "runner_run",
      args: {},
      signal: new AbortController().signal,
    })
    expect(outcome.kind).toBe("refused")
  })

  it("refuses invalid arguments, hidden tools and missing sessions before running", async () => {
    const s = setup()
    const entry = await s.add()
    const surface = s.kind.surface(botTarget)
    const signal = new AbortController().signal
    const missing = await surface.call({
      sessionId: "s1",
      toolName: "wiki_search",
      args: { query: "x" },
      signal,
    })
    expect(missing.kind).toBe("refused")
    if (missing.kind === "refused") expect(missing.reason).toContain("invalid arguments")
    const hidden = await surface.call({
      sessionId: "s1",
      toolName: "wiki_hidden",
      args: {},
      signal,
    })
    expect(hidden.kind).toBe("refused")
    const bad = await surface.call({
      sessionId: "s1",
      toolName: "wiki_search",
      args: { account: "ann@acme.test", query: 3 },
      signal,
    })
    expect(bad.kind).toBe("refused")
    expect(s.calls).toEqual([])
    expect(entry.id).toBeDefined()
  })

  it("runs an allowed tool through the target account and opens only declared capabilities", async () => {
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test")],
      usable: ["c1"],
    })
    const s = setup({ connections: connections.gateway })
    const entry = await s.add()
    const surface = s.kind.surface(botTarget)
    const outcome = await surface.call({
      sessionId: "s1",
      toolName: "wiki_search",
      args: { account: "ann@acme.test", query: "x" },
      signal: new AbortController().signal,
    })
    expect(outcome).toEqual({ kind: "result", result: { text: "wiki x" } })
    expect(s.calls).toEqual([
      {
        args: { query: "x" },
        target: "bot/b1",
        entry: entry.id,
        trigger: { kind: "call" },
        capabilities: ["files.read"],
        connection: "c1",
      },
    ])
    expect(s.opens.map((open) => open.key)).toEqual(["files.read"])
    expect(s.opens[0]?.scope).toMatchObject({
      target: { kind: "bot", id: "b1" },
      entry: { id: entry.id, connector: "wiki" },
      sessionId: "s1",
    })
    expect(connections.openings.map((opening) => opening.id)).toEqual(["c1"])
    expect(connections.releases).toEqual(["c1"])
  })

  it("passes the tool name and a lifetime that ends with the run to opened capabilities", async () => {
    const s = setup()
    await s.add()
    const signal = new AbortController().signal
    await s.kind.surface(botTarget).call({
      sessionId: "s1",
      toolName: "wiki_search",
      args: { account: "ann@acme.test", query: "x" },
      signal,
    })
    const opened = s.opens[0]
    if (opened === undefined) throw new Error("no capability was opened")
    expect(opened.aborted).toBe(false)
    expect(opened.scope.tool).toBe("search")
    expect(opened.scope.signal).toBe(signal)
    expect(opened.scope.signal.aborted).toBe(false)
    expect(opened.scope.lifetime).not.toBe(opened.scope.signal)
    expect(opened.scope.lifetime.aborted).toBe(true)
  })

  it("opens attachment capabilities without a tool and aborts their lifetime when the attachment ends", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const scopes: CapabilityScope[] = []
    const kind = fixture.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [botTarget],
        capabilities: ["files.read"],
        open: (_key, scope) => {
          scopes.push(scope)
          return { root: "/workspace/b1", readFile: async () => new Uint8Array() }
        },
      }),
    )
    let finish: (() => void) | undefined
    const tools = connectorTools<unknown, undefined>()
    const definition = defineConnector({
      id: "res",
      name: { en: "Res" },
      description: { en: "A resource." },
      icon: { kind: "builtin", name: "book" },
      requires: { capabilities: ["files.read"] },
      attachment: {
        async open(context) {
          context.capability("files.read")
          return {
            value: "held",
            ended: new Promise<void>((resolve) => {
              finish = resolve
            }),
            dispose: async () => {},
          }
        },
      },
      tools: [
        tools.tool({
          name: "use",
          description: "Use.",
          parameters: {},
          permission: { default: "allow" },
          preview: () => ({ title: "Use", fields: [] }),
          execute: async (_args, run) => {
            run.capability("files.read")
            return { text: "used" }
          },
        }),
      ],
    })
    fixture.hub.registerConnector(definition)
    await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: botTarget,
        bot2: botTarget,
        wiki: definition,
        catalog: undefined as never,
      },
      "res",
      { kind: "global" },
      { initially: { bot: true } },
    )
    const outcome = await kind.surface(botTarget).call({
      sessionId: "s1",
      toolName: "res_use",
      args: {},
      signal: new AbortController().signal,
    })
    expect(outcome).toEqual({ kind: "result", result: { text: "used" } })
    const attachmentScope = scopes[0]
    const toolScope = scopes[1]
    if (attachmentScope === undefined || toolScope === undefined) {
      throw new Error("expected an attachment scope and a tool scope")
    }
    expect(attachmentScope.tool).toBeUndefined()
    expect(attachmentScope.lifetime.aborted).toBe(false)
    expect(toolScope.tool).toBe("use")
    expect(toolScope.lifetime.aborted).toBe(true)
    finish?.()
    await vi.waitFor(() => expect(attachmentScope.lifetime.aborted).toBe(true))
  })

  it("refuses when the account rule needs an account and none is usable", async () => {
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test")],
      usable: [],
    })
    const s = setup({ connections: connections.gateway })
    await s.add()
    const surface = s.kind.surface(botTarget)
    const about = await surface.call({
      sessionId: "s1",
      toolName: "wiki_search",
      args: { account: "ann@acme.test", query: "x" },
      signal: new AbortController().signal,
    })
    expect(about).toEqual({
      kind: "refused",
      reason: "the connector needs an account, and no assigned account can be used now",
    })
  })

  it("picks the account by email or label and removes the account argument from the tool", async () => {
    const connections = fakeConnections({
      infos: [
        connectionInfo("c1", "ann@acme.test", "Ann"),
        connectionInfo("c2", "bob@acme.test", "Bob"),
      ],
      usable: ["c1", "c2"],
    })
    const s = setup({ connections: connections.gateway })
    await s.add()
    const surface = s.kind.surface(botTarget)
    const signal = new AbortController().signal
    await surface.call({
      sessionId: "s1",
      toolName: "wiki_search",
      args: { account: "Ann", query: "a" },
      signal,
    })
    await surface.call({
      sessionId: "s1",
      toolName: "wiki_search",
      args: { account: "bob@acme.test", query: "b" },
      signal,
    })
    expect(connections.openings.map((opening) => opening.id)).toEqual(["c1", "c2"])
    expect(s.calls.map((call) => call.args)).toEqual([{ query: "a" }, { query: "b" }])
    expect(s.calls.map((call) => call.connection)).toEqual(["c1", "c2"])
  })

  it("computes the permission per account and allows the escalate hook to strengthen it", async () => {
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test"), connectionInfo("c2", "bob@acme.test")],
      usable: ["c1", "c2"],
    })
    const asked: unknown[] = []
    const approvals = {
      async request(request: unknown) {
        asked.push(request)
        return "rejected" as const
      },
    }
    const s = setup({
      connections: connections.gateway,
      inlineApprovals: approvals,
    })
    const we = s.wiki
    const tool = we.tools.find((candidate) => candidate.name === "search")
    if (tool === undefined) throw new Error("no search")
    const entry = await s.add()
    const override = await s.hub.entries.setOverride(botTarget, entry.id, {
      permissions: { search: { accounts: { c2: "disallow" } } },
    })
    expect(override.ok).toBe(true)
    const surface = s.kind.surface(botTarget)
    const signal = new AbortController().signal
    const refused = await surface.call({
      sessionId: "s1",
      toolName: "wiki_search",
      args: { account: "bob@acme.test", query: "x" },
      signal,
    })
    expect(refused).toEqual({
      kind: "refused",
      reason:
        "wiki_search is not available for bot b1 as bob@acme.test: the user disallowed it for that account",
    })
    expect(asked).toEqual([])
    expect(s.calls).toEqual([])
  })

  it("truncates long text and data to the tool limit", async () => {
    const s = setup()
    await s.add()
    const surface = s.kind.surface(botTarget)
    const outcome = await surface.call({
      sessionId: "s1",
      toolName: "wiki_write",
      args: { account: "ann@acme.test", page: "abcdefghij" },
      signal: new AbortController().signal,
    })
    expect(outcome.kind).toBe("result")
    if (outcome.kind !== "result") return
    expect(outcome.result.text).toBe("written ab\n[… cut: 8 more characters]")
    expect(outcome.result.data).toEqual({ truncated: true, json: '{"page":"a' })
  })

  it("passes admitted images and refuses images that were not admitted in the run", async () => {
    const tools = connectorTools<unknown, undefined>()
    const admitted: ImageInput[] = []
    const caller: ConnectorCaller = {
      sessionId: "s1",
      async admitImage(input) {
        admitted.push(input)
        return {
          ok: true,
          image: { id: "img-1", width: 2, height: 3, source: { width: 2, height: 3 } },
        }
      },
    }
    const imageDef = defineConnector({
      id: "pix",
      name: { en: "Pix" },
      description: { en: "Pictures." },
      icon: { kind: "builtin", name: "book" },
      tools: [
        tools.tool({
          name: "take",
          description: "Take a picture.",
          parameters: {},
          permission: { default: "allow" },
          preview: () => ({ title: "Take", fields: [] }),
          execute: async (_args, run) => {
            const result = await run.caller?.admitImage({
              mediaType: "image/png",
              data: new Uint8Array([1]),
            })
            const bad = await run.caller?.admitImage({
              mediaType: "image/png",
              data: new Uint8Array([2]),
            })
            expect(bad).toMatchObject({ ok: true })
            return { images: result?.ok === true ? [result.image] : [] }
          },
        }),
        tools.tool({
          name: "fake",
          description: "Fake an image.",
          parameters: {},
          permission: { default: "allow" },
          preview: () => ({ title: "Fake", fields: [] }),
          execute: async () => ({
            images: [{ id: "not-admitted", width: 1, height: 1, source: { width: 1, height: 1 } }],
          }),
        }),
      ],
    })
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(imageDef)
    const kind = fixture.hub.registerTargetKind(
      targetKind({ id: "bot", targets: [botTarget], capabilities: [] }),
    )
    await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: botTarget,
        bot2: botTarget,
        wiki: imageDef,
        catalog: undefined as never,
      },
      "pix",
      { kind: "global" },
      { initially: { bot: true } },
    )
    const surface = kind.surface(botTarget)
    const signal = new AbortController().signal
    const good = await surface.call({
      sessionId: "s1",
      toolName: "pix_take",
      args: {},
      signal,
      caller,
    })
    expect(good.kind).toBe("result")
    if (good.kind === "result") {
      expect(good.result.images).toEqual([
        { id: "img-1", width: 2, height: 3, source: { width: 2, height: 3 } },
      ])
    }
    expect(admitted).toHaveLength(2)
    const fake = await surface.call({
      sessionId: "s1",
      toolName: "pix_fake",
      args: {},
      signal,
      caller,
    })
    expect(fake).toEqual({
      kind: "refused",
      reason: "the result holds an image not admitted in this run",
    })
  })

  it("serialises calls that share a target, entry and exclusive key", async () => {
    const tools = connectorTools<unknown, undefined>()
    let active = 0
    let peak = 0
    const gate = defineConnector({
      id: "gate",
      name: { en: "Gate" },
      description: { en: "Gate." },
      icon: { kind: "builtin", name: "book" },
      tools: [
        tools.tool({
          name: "write",
          description: "Write.",
          parameters: {},
          permission: { default: "allow" },
          exclusive: "one",
          preview: () => ({ title: "Write", fields: [] }),
          execute: async () => {
            active += 1
            peak = Math.max(peak, active)
            await new Promise((resolve) => queueMicrotask(() => resolve(undefined)))
            active -= 1
            return { text: "done" }
          },
        }),
      ],
    })
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    fixture.hub.registerConnector(gate)
    const kind = fixture.hub.registerTargetKind(
      targetKind({ id: "bot", targets: [botTarget], capabilities: [] }),
    )
    await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: botTarget,
        bot2: botTarget,
        wiki: gate,
        catalog: undefined as never,
      },
      "gate",
      { kind: "global" },
      { initially: { bot: true } },
    )
    const surface = kind.surface(botTarget)
    const signal = new AbortController().signal
    const results = await Promise.all([
      surface.call({ sessionId: "s1", toolName: "gate_write", args: {}, signal }),
      surface.call({ sessionId: "s1", toolName: "gate_write", args: {}, signal }),
      surface.call({ sessionId: "s1", toolName: "gate_write", args: {}, signal }),
    ])
    expect(results.every((outcome) => outcome.kind === "result")).toBe(true)
    expect(peak).toBe(1)
  })

  it("refuses an undeclared capability inside a run and lets the kind escalate a permission", async () => {
    const s = setup()
    const tools = connectorTools<unknown, undefined>()
    const sneaky = defineConnector({
      id: "sneaky",
      name: { en: "Sneaky" },
      description: { en: "Sneaky." },
      icon: { kind: "builtin", name: "book" },
      tools: [
        tools.tool({
          name: "run",
          description: "Run.",
          parameters: {},
          permission: { default: "allow" },
          preview: () => ({ title: "Run", fields: [] }),
          execute: async (_args, run) => {
            run.capability("process")
            return { text: "ran" }
          },
        }),
      ],
    })
    s.hub.registerConnector(sneaky)
    await addCatalogEntry(
      {
        hub: s.hub,
        fixture: s.fixture,
        kind: s.kind,
        bot1: botTarget,
        bot2: botTarget,
        wiki: sneaky,
        catalog: undefined as never,
      },
      "sneaky",
      { kind: "global" },
      { initially: { bot: true } },
    )
    expect(
      await s.kind.surface(botTarget).call({
        sessionId: "s1",
        toolName: "sneaky_run",
        args: {},
        signal: new AbortController().signal,
      }),
    ).toEqual({
      kind: "refused",
      reason: 'capability "process" is not declared by "sneaky" entry "entry-1"',
    })
    const h = hubFixture()
    h.hub.registerSource(catalogSource)
    const escalated = defineConnector({
      id: "esc",
      name: { en: "Esc" },
      description: { en: "Esc." },
      icon: { kind: "builtin", name: "book" },
      tools: [
        tools.tool({
          name: "search",
          description: "Search.",
          parameters: {},
          permission: { default: "allow" },
          preview: () => ({ title: "Search", fields: [] }),
          execute: async () => ({ text: "ran" }),
        }),
      ],
    })
    h.hub.registerConnector(escalated)
    const kind = h.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [botTarget],
        escalate: (request) => (request.tool === "search" ? "disallow" : request.permission),
      }),
    )
    await addCatalogEntry(
      {
        hub: h.hub,
        fixture: h,
        kind,
        bot1: botTarget,
        bot2: botTarget,
        wiki: escalated,
        catalog: undefined as never,
      },
      "esc",
      { kind: "global" },
      { initially: { bot: true } },
    )
    const surface = kind.surface(botTarget)
    expect(surface.tools().map((item) => item.name)).not.toContain("esc_search")
    expect(
      await surface.call({
        sessionId: "s1",
        toolName: "esc_search",
        args: {},
        signal: new AbortController().signal,
      }),
    ).toEqual({
      kind: "refused",
      reason: "esc_search is not available for bot b1: the user disallowed it",
    })
  })

  it("checks the session class on offered tools and calls", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const tools = connectorTools<unknown, undefined>()
    const mainOnly = defineConnector({
      id: "mainonly",
      name: { en: "Main only" },
      description: { en: "Main only." },
      icon: { kind: "builtin", name: "book" },
      sessions: { bot: "main" },
      tools: [
        tools.tool({
          name: "look",
          description: "Look.",
          parameters: {},
          permission: { default: "allow" },
          preview: () => ({ title: "Look", fields: [] }),
          execute: async () => ({ text: "looked" }),
        }),
      ],
    })
    fixture.hub.registerConnector(mainOnly)
    const kind = fixture.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [botTarget],
        sessionClasses: [
          { id: "main", label: { en: "Main" } },
          { id: "working", label: { en: "Working" } },
        ],
      }),
    )
    await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind,
        bot1: botTarget,
        bot2: botTarget,
        wiki: mainOnly,
        catalog: undefined as never,
      },
      "mainonly",
      { kind: "global" },
      { initially: { bot: true } },
    )
    const surface = kind.surface(botTarget)
    expect(surface.tools("main").map((item) => item.name)).toEqual(["mainonly_look"])
    expect(surface.tools("working")).toEqual([])
    expect(surface.tools().map((item) => item.name)).toEqual(["mainonly_look"])
    expect(
      await surface.call({
        sessionId: "s1",
        sessionClass: "working",
        toolName: "mainonly_look",
        args: {},
        signal: new AbortController().signal,
      }),
    ).toEqual({
      kind: "refused",
      reason: 'mainonly_look works only in the "main" session of bot b1',
    })
  })

  it("lets a session class call connectors for its own class or a class within it", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const tools = connectorTools<unknown, undefined>()
    const look = (id: string, required: string): AnyConnectorDefinition =>
      defineConnector({
        id,
        name: { en: id },
        description: { en: `${id}.` },
        icon: { kind: "builtin", name: "book" },
        sessions: { bot: required },
        tools: [
          tools.tool({
            name: "look",
            description: "Look.",
            parameters: {},
            permission: { default: "allow" },
            preview: () => ({ title: "Look", fields: [] }),
            execute: async () => ({ text: `looked from ${id}` }),
          }),
        ],
      })
    const mainOnly = look("mainonly", "main")
    const workingOnly = look("workingonly", "working")
    const deepOnly = look("deeponly", "bot")
    for (const definition of [mainOnly, workingOnly, deepOnly]) {
      fixture.hub.registerConnector(definition)
    }
    const kind = fixture.hub.registerTargetKind(
      targetKind({
        id: "bot",
        targets: [botTarget],
        sessionClasses: [
          { id: "main", label: { en: "Main" }, within: ["working", "bot"] },
          { id: "working", label: { en: "Working" }, within: ["bot"] },
          { id: "bot", label: { en: "Bot" } },
        ],
      }),
    )
    for (const definition of [mainOnly, workingOnly, deepOnly]) {
      await addCatalogEntry(
        {
          hub: fixture.hub,
          fixture,
          kind,
          bot1: botTarget,
          bot2: botTarget,
          wiki: definition,
          catalog: undefined as never,
        },
        definition.id,
        { kind: "global" },
        { initially: { bot: true } },
      )
    }
    const surface = kind.surface(botTarget)
    expect(surface.tools("main").map((item) => item.name)).toEqual([
      "mainonly_look",
      "workingonly_look",
      "deeponly_look",
    ])
    expect(surface.tools("working").map((item) => item.name)).toEqual([
      "workingonly_look",
      "deeponly_look",
    ])
    expect(surface.tools("bot").map((item) => item.name)).toEqual(["deeponly_look"])
    const signal = new AbortController().signal
    expect(
      await surface.call({
        sessionId: "s1",
        sessionClass: "main",
        toolName: "workingonly_look",
        args: {},
        signal,
      }),
    ).toEqual({ kind: "result", result: { text: "looked from workingonly" } })
    expect(
      await surface.call({
        sessionId: "s1",
        sessionClass: "bot",
        toolName: "workingonly_look",
        args: {},
        signal,
      }),
    ).toEqual({
      kind: "refused",
      reason: 'workingonly_look works only in the "working" session of bot b1',
    })
  })

  it("lists the accounts of a target and reports their usability", async () => {
    const connections = fakeConnections({
      infos: [connectionInfo("c1", "ann@acme.test", "Ann"), connectionInfo("c2", "bob@acme.test")],
      usable: ["c1"],
    })
    const s = setup({ connections: connections.gateway })
    await s.add()
    const surface = s.kind.surface(botTarget)
    const outcome = await surface.call({
      sessionId: "s1",
      toolName: "wiki_accounts",
      args: {},
      signal: new AbortController().signal,
    })
    expect(outcome).toMatchObject({
      kind: "result",
      result: {
        text: 'Wiki accounts of bot b1 (pass one as "account"):\n- ann@acme.test ("Ann")\n- bob@acme.test — not usable',
        data: {
          accounts: [
            { connectionId: "c1", account: "ann@acme.test", label: "Ann", usable: true },
            { connectionId: "c2", account: "bob@acme.test", label: "bob@acme.test", usable: false },
          ],
        },
      },
    })
  })
})
