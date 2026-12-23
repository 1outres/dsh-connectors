import type {
  ConnectorAccountRule,
  ConnectorEntry,
  ConnectorHub,
  ConnectorJson,
  Permission,
  ProcessSpawn,
  TargetRef,
} from "../../contract"
import { type McpSecretValues, mcpSecretAccessOf } from "../../mcp/auth"
import {
  MCP_CALL_TIMEOUT_MS,
  MCP_CLIENT_INFO,
  MCP_LIST_TIMEOUT_MS,
  MCP_MAX_RESPONSE_BYTES,
  MCP_START_TIMEOUT_MS,
} from "../../mcp/constants"
import { discoverMcpOAuth } from "../../mcp/discovery"
import type { McpFetch } from "../../mcp/fetch"
import { createHttpTransport } from "../../mcp/http"
import { openMcpSession } from "../../mcp/session"
import { mcpHttpSenderOf, mcpStdioToolList } from "../../mcp/session-pool"
import { planMcpTools } from "../../mcp/tools"
import type { McpOAuthDiscovery } from "../../shared/mcp-oauth"
import { oauthScopesOf } from "../../shared/mcp-oauth"
import {
  MCP_SOURCE_ID,
  type McpServerInput,
  type McpSourceState,
  mcpConfigOf,
  mcpProviderIdOf,
  parseMcpServerInput,
  parseMcpSourceState,
} from "../../shared/mcp-server"
import {
  isMcpToolUsable,
  type McpPinnedTool,
  type McpServerTool,
  sameMcpValue,
} from "../../shared/mcp-tools"
import { isPermission } from "../../shared/permissions"
import type { ConnectionGateway } from "../connection-gateway"
import type { ConnectorRepository } from "../repository"
import { createMcpProvider } from "./provider"

export interface McpLoadOptions {
  readonly signal: AbortSignal
  readonly connectionId?: string
  readonly target?: TargetRef
}

export interface McpOperations {
  discover(entryId: string, signal?: AbortSignal): Promise<McpOAuthDiscovery>
  loadTools(entryId: string, options: McpLoadOptions): Promise<readonly McpPinnedTool[]>
  pinTools(entryId: string, permissions?: Readonly<Record<string, Permission>>): Promise<void>
  acceptChanges(entryId: string, options: McpLoadOptions): Promise<readonly McpPinnedTool[]>
  sync(): Promise<void>
  dispose(): void
}

export interface McpOperationsDeps {
  readonly hub: Pick<ConnectorHub, "entries" | "registerProvider">
  readonly repository: ConnectorRepository
  readonly gateway: ConnectionGateway
  readonly fetch: McpFetch
  readonly deadline: (ms: number) => AbortSignal
  readonly now: () => number
  readonly writeState: (entryId: string, state: ConnectorJson) => Promise<void>
  readonly processFor: (
    target: TargetRef,
    entry: ConnectorEntry,
    signal: AbortSignal,
    lifetime: AbortSignal,
  ) => ProcessSpawn | undefined
  readonly warn: (message: string) => void
}

interface EntryContext {
  readonly entry: ConnectorEntry
  readonly input: McpServerInput
  readonly state: McpSourceState
}

interface DesiredProvider {
  readonly config: unknown
  readonly input: McpServerInput
  readonly discovery?: McpOAuthDiscovery
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const plainSignal = () => new AbortController().signal

function accountRuleOf(
  input: McpServerInput,
  state: McpSourceState,
): ConnectorAccountRule | undefined {
  if (input.transport.kind === "stdio") {
    return input.transport.accountEnv.length === 0
      ? undefined
      : { kind: "secret", provider: mcpProviderIdOf(input.id) }
  }
  switch (input.auth.kind) {
    case "none":
      return undefined
    case "header":
      return { kind: "credential", provider: mcpProviderIdOf(input.id) }
    case "oauth": {
      const scopes = oauthScopesOf(input.auth, state.oauth)
      if (scopes.length === 0) throw new Error("this MCP server has no OAuth scopes yet")
      return { kind: "oauth", provider: mcpProviderIdOf(input.id), scopes: [...scopes] }
    }
  }
}

export function createMcpOperations(deps: McpOperationsDeps): McpOperations {
  let tail: Promise<void> = Promise.resolve()
  let closed = false
  const registered = new Map<string, { readonly config: unknown; readonly dispose: () => void }>()
  const attempted = new Map<string, unknown>()
  const conflicts = new Set<string>()

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work, work)
    tail = next.then(
      () => {},
      () => {},
    )
    return next
  }

  const contextOf = (entryId: string): EntryContext => {
    const entry = deps.repository.entry(entryId)
    if (entry === undefined || entry.source.id !== MCP_SOURCE_ID) {
      throw new Error(`there is no MCP server entry "${entryId}"`)
    }
    const input = parseMcpServerInput(entry.source.input)
    if (!input.ok) throw new Error(input.problem.en)
    const rawState = deps.repository.state(entryId)
    if (rawState === undefined) throw new Error(`the MCP entry "${entryId}" has no state`)
    const state = parseMcpSourceState(rawState)
    if (!state.ok) throw new Error(state.problem.en)
    if (!sameMcpValue(state.value.config, mcpConfigOf(input.value))) {
      throw new Error("the stored state of this MCP server belongs to another configuration")
    }
    return { entry, input: input.value, state: state.value }
  }

  const discoverInto = async (
    input: McpServerInput,
    signal: AbortSignal,
  ): Promise<McpOAuthDiscovery> => {
    if (input.transport.kind !== "http" || input.auth.kind !== "oauth") {
      throw new Error("only an MCP server that signs in with OAuth has an authorization server")
    }
    return discoverMcpOAuth({
      fetch: deps.fetch,
      signal,
      deadline: deps.deadline,
      serverUrl: input.transport.url,
      scopes: input.auth.scopes,
      now: deps.now,
    })
  }

  const listHttpTools = async (
    context: EntryContext,
    options: McpLoadOptions,
  ): Promise<readonly McpServerTool[]> => {
    let release: (() => Promise<void>) | undefined
    try {
      let access: unknown
      if (context.input.auth.kind === "none") {
        if (options.connectionId !== undefined) {
          throw new Error("this MCP server needs no account")
        }
      } else {
        if (options.connectionId === undefined) {
          throw new Error("choose an account before you load the tools of this MCP server")
        }
        const rule = accountRuleOf(context.input, context.state)
        if (rule === undefined) throw new Error("this MCP server needs no account")
        const opened = await deps.gateway.open(options.connectionId, rule, options.signal)
        if (!opened.ok) throw new Error(opened.reason.en)
        release = opened.release
        access = opened.connection.access
      }
      const sender = mcpHttpSenderOf(context.input, access, deps.fetch, deps.deadline)
      const session = await openMcpSession({
        transport: createHttpTransport({
          sender,
          maxResponseBytes: MCP_MAX_RESPONSE_BYTES,
          timeoutMs: MCP_CALL_TIMEOUT_MS,
        }),
        deadline: deps.deadline,
        clientInfo: MCP_CLIENT_INFO,
        timeouts: { start: MCP_START_TIMEOUT_MS, list: MCP_LIST_TIMEOUT_MS },
        signal: options.signal,
      })
      try {
        return await session.listTools(options.signal)
      } finally {
        try {
          await session.close()
        } catch (error) {
          deps.warn(`connector-hub: could not close an MCP session: ${messageOf(error)}`)
        }
      }
    } finally {
      if (release !== undefined) {
        try {
          await release()
        } catch (error) {
          deps.warn(`connector-hub: could not release an MCP account: ${messageOf(error)}`)
        }
      }
    }
  }

  const serverTools = async (
    context: EntryContext,
    options: McpLoadOptions,
  ): Promise<readonly McpServerTool[]> => {
    if (context.input.transport.kind === "http") return listHttpTools(context, options)
    const transport = context.input.transport
    const needsAccount = transport.accountEnv.length > 0
    if (needsAccount && options.connectionId === undefined) {
      throw new Error("choose an account before you load the tools of this server")
    }
    if (!needsAccount && options.connectionId !== undefined) {
      throw new Error("this MCP server has no account to choose")
    }
    let values: McpSecretValues = {}
    let release: (() => Promise<void>) | undefined
    if (options.connectionId !== undefined) {
      const rule = accountRuleOf(context.input, context.state)
      if (rule === undefined) throw new Error("this MCP server needs no account")
      const opened = await deps.gateway.open(options.connectionId, rule, options.signal)
      if (!opened.ok) throw new Error(opened.reason.en)
      release = opened.release
      try {
        values = mcpSecretAccessOf(opened.connection.access).values
      } catch (error) {
        await release()
        throw error
      }
    }
    const lifetime = new AbortController()
    try {
      if (options.target === undefined) {
        throw new Error("choose a target before you load the tools of a stdio MCP server")
      }
      const process = deps.processFor(
        options.target,
        context.entry,
        options.signal,
        lifetime.signal,
      )
      if (process === undefined) {
        throw new Error(
          `the target "${options.target.kind}/${options.target.id}" has no process capability to run this MCP server`,
        )
      }
      return await mcpStdioToolList({
        process,
        transport,
        values,
        deadline: deps.deadline,
        signal: options.signal,
        warn: deps.warn,
      })
    } finally {
      lifetime.abort()
      if (release !== undefined) {
        try {
          await release()
        } catch (error) {
          deps.warn(`connector-hub: could not release an MCP account: ${messageOf(error)}`)
        }
      }
    }
  }

  const syncNow = async (): Promise<void> => {
    if (closed) return
    const entries = deps.repository.entries().filter((entry) => entry.source.id === MCP_SOURCE_ID)
    const contexts: EntryContext[] = []
    for (const entry of entries) {
      try {
        contexts.push(contextOf(entry.id))
      } catch (error) {
        deps.warn(`connector-hub: could not read MCP entry "${entry.id}": ${messageOf(error)}`)
      }
    }
    const updated: EntryContext[] = []
    for (const context of contexts) {
      if (
        context.input.transport.kind === "http" &&
        context.input.auth.kind === "oauth" &&
        context.state.oauth === undefined
      ) {
        const previous = attempted.get(context.entry.id)
        if (previous === undefined || !sameMcpValue(previous, context.state.config)) {
          attempted.set(context.entry.id, context.state.config)
          try {
            const oauth = await discoverInto(context.input, plainSignal())
            await deps.writeState(context.entry.id, { ...context.state, oauth })
            updated.push({ ...context, state: { ...context.state, oauth } })
          } catch (error) {
            deps.warn(
              `connector-hub: could not find the authorization server of "${context.input.name}": ${messageOf(error)}`,
            )
            updated.push(context)
          }
        } else {
          updated.push(context)
        }
        continue
      }
      if (context.state.oauth !== undefined) attempted.delete(context.entry.id)
      updated.push(context)
    }
    const desired = new Map<string, DesiredProvider>()
    const conflicted = new Set<string>()
    for (const context of updated) {
      const { input, state } = context
      if (
        input.transport.kind === "http"
          ? input.auth.kind === "none"
          : input.transport.accountEnv.length === 0
      ) {
        continue
      }
      const providerId = mcpProviderIdOf(input.id)
      const config =
        input.transport.kind === "stdio"
          ? {
              kind: "secret",
              name: input.name,
              service: input.id,
              transport: input.transport,
            }
          : input.auth.kind === "header"
            ? {
                kind: "header",
                name: input.name,
                service: input.id,
                transport: input.transport,
                auth: input.auth,
              }
            : {
                kind: "oauth",
                name: input.name,
                service: input.id,
                transport: input.transport,
                auth: input.auth,
                oauth: state.oauth,
              }
      if (
        input.transport.kind === "http" &&
        input.auth.kind === "oauth" &&
        state.oauth === undefined
      ) {
        continue
      }
      const existing = desired.get(providerId)
      if (existing !== undefined) {
        if (!sameMcpValue(existing.config, config)) {
          conflicted.add(providerId)
          if (!conflicts.has(providerId)) {
            conflicts.add(providerId)
            deps.warn(
              `connector-hub: more than one MCP server needs the provider "${providerId}" with different settings`,
            )
          }
        }
        continue
      }
      desired.set(providerId, {
        config,
        input,
        ...(state.oauth === undefined ? {} : { discovery: state.oauth }),
      })
    }
    for (const providerId of conflicted) desired.delete(providerId)
    for (const [providerId, entry] of [...registered]) {
      if (desired.has(providerId)) continue
      entry.dispose()
      registered.delete(providerId)
    }
    for (const [providerId, want] of desired) {
      const existing = registered.get(providerId)
      if (existing !== undefined && sameMcpValue(existing.config, want.config)) continue
      existing?.dispose()
      registered.delete(providerId)
      try {
        const provider = createMcpProvider(want.input, want.discovery, {
          fetch: deps.fetch,
          deadline: deps.deadline,
        })
        if (provider === undefined) continue
        const dispose = deps.hub.registerProvider(provider)
        registered.set(providerId, { config: want.config, dispose })
      } catch (error) {
        deps.warn(
          `connector-hub: could not register the provider "${providerId}": ${messageOf(error)}`,
        )
      }
    }
  }

  const stop = deps.hub.entries.subscribe(() => {
    void enqueue(syncNow).catch((error: unknown) => {
      deps.warn(`connector-hub: could not sync the MCP servers: ${messageOf(error)}`)
    })
  })

  void enqueue(syncNow).catch((error: unknown) => {
    deps.warn(`connector-hub: could not sync the MCP servers: ${messageOf(error)}`)
  })

  return {
    discover(entryId, signal) {
      return enqueue(async () => {
        const context = contextOf(entryId)
        const oauth = await discoverInto(context.input, signal ?? plainSignal())
        await deps.writeState(entryId, { ...context.state, oauth })
        attempted.delete(entryId)
        await syncNow()
        return oauth
      })
    },
    loadTools(entryId, options) {
      return enqueue(async () => {
        const context = contextOf(entryId)
        if (context.state.phase !== "draft") {
          throw new Error("only a draft MCP server can load its tools")
        }
        const tools = await serverTools(context, options)
        const planned = planMcpTools(context.input.id, tools, context.state.tools ?? [])
        await deps.writeState(entryId, { ...context.state, tools: planned })
        return planned
      })
    },
    pinTools(entryId, permissions) {
      return enqueue(async () => {
        const context = contextOf(entryId)
        if (context.state.phase !== "draft") {
          throw new Error("only a draft MCP server can save its tools")
        }
        const current = context.state.tools
        if (current === undefined) throw new Error("load the tools before you save them")
        if (permissions !== undefined) {
          const usable = new Set(current.filter(isMcpToolUsable).map((tool) => tool.mcpName))
          for (const mcpName of Object.keys(permissions)) {
            if (!usable.has(mcpName)) {
              throw new Error(`"${mcpName}" is not a usable tool of this MCP server`)
            }
          }
        }
        const tools = current.map((tool): McpPinnedTool => {
          if (!isMcpToolUsable(tool)) return tool
          const chosen = permissions?.[tool.mcpName] ?? tool.permission
          if (!isPermission(chosen)) {
            throw new Error(`the permission of "${tool.mcpName}" is not allow, ask or disallow`)
          }
          return { ...tool, permission: chosen }
        })
        await deps.writeState(entryId, { ...context.state, tools, phase: "active" })
      })
    },
    acceptChanges(entryId, options) {
      return enqueue(async () => {
        const context = contextOf(entryId)
        if (context.state.phase !== "changed") {
          throw new Error("only a changed MCP server has changes to accept")
        }
        const tools = await serverTools(context, options)
        const planned = planMcpTools(context.input.id, tools, context.state.tools ?? [])
        await deps.writeState(entryId, { ...context.state, tools: planned, phase: "active" })
        return planned
      })
    },
    sync() {
      return enqueue(syncNow)
    },
    dispose() {
      if (closed) return
      closed = true
      stop()
      for (const entry of registered.values()) entry.dispose()
      registered.clear()
    },
  }
}
