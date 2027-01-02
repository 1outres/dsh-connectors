import { createHash, randomBytes, randomUUID } from "node:crypto"
import { accessSync, constants, realpathSync, statSync } from "node:fs"
import type { Context } from "@deepseek-ai/cordis"
import z from "@deepseek-ai/schemastery"
import {
  CONNECTION_CALLBACK_PATH,
  type ConnectorEntry,
  type ConnectorEntryView,
  type ConnectorText,
  type EventRecord,
  HUB_SERVICE,
  type Inquiry,
  type TargetKind,
} from "./contract"
import { createConnectionAccounts } from "./host/accounts/accounts"
import type { CredentialFetch } from "./host/accounts/credential-http"
import {
  type ClientRecord,
  CONNECTOR_ACCOUNTS_DOMAIN,
  type ConnectionRecord,
  type RemovalRecord,
} from "./host/accounts/domain"
import type { OAuthFetch } from "./host/accounts/oauth"
import type { CredentialRecords } from "./host/accounts/secret-record"
import { HostAgentTools } from "./host/agent-tools"
import { catalogSource } from "./host/catalog-source"
import {
  CONNECTORS_DOMAIN,
  type ConsentRecord,
  type EntryOverrideRecord,
  type EntryStateRecord,
  type PendingCallRecord,
} from "./host/domain"
import {
  type WorkspaceDirectory,
  type WorkspacePlace,
  workspacePlacesOf,
} from "./host/dsh-workspaces"
import type { EventStreamRecord } from "./host/events/domain"
import { CONNECTOR_FEED_DOMAIN } from "./host/feed/domain"
import type { HostToolMount } from "./host/host-tools"
import { createConnectorHub } from "./host/hub"
import { createImageCaller, type ImageServices } from "./host/images"
import { createMcpAccountOpener } from "./host/mcp/account"
import { createMcpOperations } from "./host/mcp/operations"
import { createMcpSource } from "./host/mcp/source"
import { createWriteQueue } from "./host/queue"
import { createAccountsHandlers } from "./host/remote/accounts"
import { createAsksHandlers } from "./host/remote/asks"
import { createEntriesHandlers } from "./host/remote/entries"
import { createInquiriesHandlers } from "./host/remote/inquiries"
import { createMcpHandlers } from "./host/remote/mcp"
import { registerRemoteContract, type TypertRegistry } from "./host/remote/registration"
import { type ConnectorTable, createConnectorRepository } from "./host/repository"
import type { WorkspaceFileReader } from "./host/workspace-files"
import { createWorkspaceKind, type WorkspaceTarget } from "./host/workspace-kind"
import type { HostSubprocess } from "./host/workspace-process"
import {
  type ConfinedArgv,
  createWorkspaceWriting,
  type SandboxExecutionPolicy,
  type WorkspaceProcess,
  type WorkspaceShell,
} from "./host/workspace-write"
import type { McpFetch } from "./mcp/fetch"
import {
  HubAccountsRemoteService,
  HubAsksRemoteService,
  HubEntriesRemoteService,
  HubInquiriesRemoteService,
  HubMcpRemoteService,
} from "./remote/services"

export const name = "connector-hub"

export const inject = ["storageDomain"]

export const Config = z.object({})

interface ConnectorsDomain {
  table(name: "entries"): ConnectorTable<ConnectorEntry>
  table(name: "entry_states"): ConnectorTable<EntryStateRecord>
  table(name: "overrides"): ConnectorTable<EntryOverrideRecord>
  table(name: "pending_calls"): ConnectorTable<PendingCallRecord>
  table(name: "consents"): ConnectorTable<ConsentRecord>
  close(): Promise<void>
}

interface AccountsDomain {
  table(name: "connections"): ConnectorTable<ConnectionRecord>
  table(name: "clients"): ConnectorTable<ClientRecord>
  table(name: "removals"): ConnectorTable<RemovalRecord>
  close(): Promise<void>
}

interface FeedDomain {
  table(name: "streams"): ConnectorTable<EventStreamRecord>
  table(name: "records"): ConnectorTable<EventRecord>
  table(name: "inquiries"): ConnectorTable<Inquiry>
  close(): Promise<void>
}

interface CredentialService {
  readRecord(
    key: string,
  ): Promise<{ readonly kind: string; readonly payload?: unknown } | undefined>
  modifyRecord(
    key: string,
    mutate: () => Promise<{ kind: "grant"; payload: object } | undefined>,
  ): Promise<unknown>
  deleteRecord(key: string): Promise<unknown>
}

interface WebServerServices {
  webServer: {
    register(route: {
      readonly kind: "exact"
      readonly path: string
      resource(request: Request): Promise<Response>
    }): () => void
  }
}

interface AgentLike {
  readonly id: string
  readonly session: {
    readonly header: {
      readonly origin?: string
      readonly parentSession?: string
    }
  }
  readonly model: {
    current(): { readonly provider: string; readonly model: string } | undefined
  }
}

interface ApprovalService {
  request(request: {
    readonly agent: AgentLike
    readonly toolName: string
    readonly reason: string
    readonly displayReason: ConnectorText
    readonly signal: AbortSignal
  }): Promise<"allowed-once" | "rejected" | "cancelled" | "unavailable">
}

interface AgentsService {
  list(): readonly AgentLike[]
  get(id: string): AgentLike | undefined
}

interface WorkingDirectoryService {
  host(session: unknown): { readonly id: string; readonly cwd: string } | undefined
}

interface SandboxService {
  confine(
    argv: readonly string[],
    policy: SandboxExecutionPolicy,
    signal?: AbortSignal,
  ): Promise<ConfinedArgv>
}

interface SandboxPolicyService {
  resolve(request?: { readonly session?: AgentLike["session"] }): SandboxExecutionPolicy
}

interface SubprocessService extends HostSubprocess {
  terminalEnvironment(): Promise<{ readonly platform: WorkspaceShell }>
}

interface ToolsService {
  include(registry: HostAgentTools["entries"]): () => void
}

interface HostContext {
  storageDomain: {
    open(spec: typeof CONNECTORS_DOMAIN): Promise<ConnectorsDomain>
    open(spec: typeof CONNECTOR_ACCOUNTS_DOMAIN): Promise<AccountsDomain>
    open(spec: typeof CONNECTOR_FEED_DOMAIN): Promise<FeedDomain>
  }
  effect(setup: () => unknown, label?: string): unknown
  provide(name: string, value: unknown): void
  inject(names: readonly string[], callback: (context: HostContext) => void): unknown
  on(name: "domain/changed", listener: (change: { readonly domain: string }) => void): () => void
  on(name: "agent/created", listener: (event: { readonly agent: AgentLike }) => void): () => void
  on(
    name: "agent/status",
    listener: (event: { readonly agent: AgentLike; readonly status: string }) => void,
  ): () => void
  on(name: "agent/disposed", listener: (event: { readonly agent: AgentLike }) => void): () => void
  on(name: "agent-preset/selected", listener: (sessionId: string) => void): () => void
  logger: {
    info(message: string): void
    warn(message: string): void
  }
}

function canonicalPathOf(path: string): string {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

function usableWorkdir(path: string): boolean {
  try {
    if (!statSync(path).isDirectory()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function hashOf(text: string): string {
  return createHash("sha256").update(text).digest("hex")
}

export async function apply(ctx: Context): Promise<void> {
  const host = ctx as unknown as HostContext
  const warn = (message: string) => host.logger.warn(message)
  const log = (message: string) => host.logger.info(message)

  const timers = new Set<ReturnType<typeof setTimeout>>()
  const later = (ms: number, work: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer)
      work()
    }, ms)
    timers.add(timer)
    return () => {
      clearTimeout(timer)
      timers.delete(timer)
    }
  }
  host.effect(
    () => () => {
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
    },
    "connector-hub: timers",
  )

  let credentialService: CredentialService | undefined
  const credentials = (): CredentialService => {
    if (credentialService === undefined) {
      throw new Error("DSH's credential store is not available, so no account can be used")
    }
    return credentialService
  }
  const credentialRecords: CredentialRecords = {
    readRecord: (key) => credentials().readRecord(key),
    modifyRecord: (key, mutate) => credentials().modifyRecord(key, mutate),
    deleteRecord: (key) => credentials().deleteRecord(key),
  }
  host.inject(["credentials"], (credentialsCtx) => {
    const records = (credentialsCtx as unknown as { credentials: CredentialService }).credentials
    credentialsCtx.effect(() => {
      credentialService = records
      return () => {
        credentialService = undefined
      }
    }, "connector-hub: account credentials")
  })

  const domain = await host.storageDomain.open(CONNECTORS_DOMAIN)
  const accountsDomain = await host.storageDomain.open(CONNECTOR_ACCOUNTS_DOMAIN)
  const feedDomain = await host.storageDomain.open(CONNECTOR_FEED_DOMAIN)
  const repository = createConnectorRepository({
    entries: domain.table("entries"),
    states: domain.table("entry_states"),
    overrides: domain.table("overrides"),
    pendingCalls: domain.table("pending_calls"),
    consents: domain.table("consents"),
  })
  const oauthFetch: OAuthFetch = (url, init) => fetch(url, init)
  const credentialFetch: CredentialFetch = (url, init) => fetch(url, init)
  const accountsQueue = createWriteQueue()
  let approvalService: ApprovalService | undefined
  let agentsService: AgentsService | undefined
  let fsService: WorkspaceFileReader | undefined
  let sandbox: SandboxService | undefined
  let sandboxPolicy: SandboxPolicyService | undefined
  let subprocessService: SubprocessService | undefined
  let shell: WorkspaceShell | undefined
  let imageServices: ImageServices | undefined
  let workspaceKind: TargetKind | undefined
  const workspaceListeners = new Set<() => void>()
  const workspaceChanged = (): void => {
    for (const listener of [...workspaceListeners]) listener()
  }
  const workspaceSubscribe = (listener: () => void): (() => void) => {
    workspaceListeners.add(listener)
    return () => {
      workspaceListeners.delete(listener)
    }
  }

  const runtime = createConnectorHub({
    repository,
    newId: () => randomUUID(),
    newInquiryId: () => `inq-${randomUUID()}`,
    feed: {
      streams: feedDomain.table("streams"),
      records: feedDomain.table("records"),
      inquiries: feedDomain.table("inquiries"),
    },
    now: Date.now,
    later,
    log,
    warn,
    connections: (connectors) =>
      createConnectionAccounts({
        queue: accountsQueue,
        connections: accountsDomain.table("connections"),
        clients: accountsDomain.table("clients"),
        removals: accountsDomain.table("removals"),
        connectors,
        credentials: credentialRecords,
        credentialsReady: () => credentialService !== undefined,
        oauthFetch,
        credentialFetch,
        now: Date.now,
        newConnectionId: () => `conn-${randomBytes(6).toString("hex")}`,
        newAttemptId: () => `att-${randomBytes(6).toString("hex")}`,
        secret: () => randomBytes(32).toString("base64url"),
        challenge: (verifier) => createHash("sha256").update(verifier).digest("base64url"),
        later,
        deadline: (ms) => AbortSignal.timeout(ms),
        warn,
      }),
    inlineApprovals: () => {
      if (approvalService === undefined || agentsService === undefined) return undefined
      const approvals = approvalService
      const agents = agentsService
      return {
        async request(request) {
          const agent = agents.get(request.sessionId)
          if (agent === undefined) {
            throw new Error(`the session "${request.sessionId}" is not running`)
          }
          return approvals.request({
            agent,
            toolName: request.toolName,
            reason: request.reason,
            displayReason: request.displayReason,
            signal: request.signal,
          })
        },
      }
    },
  })
  host.inject(["credentials"], (credentialsCtx) => {
    const records = (credentialsCtx as unknown as { credentials: CredentialService }).credentials
    credentialsCtx.effect(() => {
      credentialService = records
      runtime.connections.reloadClients()
      return () => {
        credentialService = undefined
      }
    }, "connector-hub: account credentials")
  })
  host.effect(
    () => async () => {
      await runtime.dispose()
      await domain.close()
      await accountsDomain.close()
      await feedDomain.close()
    },
    "connector-hub: storage and state",
  )
  const source = runtime.hub.registerSource(catalogSource)
  host.effect(
    () => () => {
      source.dispose()
    },
    "connector-hub: catalog source",
  )
  const mcpFetch: McpFetch = (url, init) => fetch(url, init)
  const mcpOpenAccount = createMcpAccountOpener({
    entries: runtime.hub.entries,
    repository,
    gateway: runtime.connections.gateway,
  })
  const mcpSource = createMcpSource({
    fetch: mcpFetch,
    deadline: (ms) => AbortSignal.timeout(ms),
    readState: (entryId) => repository.state(entryId),
    writeState: (entryId, state) => mcpSourceHandle.writeState(entryId, state),
    warn,
    openAccount: mcpOpenAccount,
  })
  const mcpSourceHandle = runtime.hub.registerSource(mcpSource)
  host.effect(
    () => () => {
      mcpSourceHandle.dispose()
    },
    "connector-hub: mcp source",
  )
  const mcpEntryView = (entry: ConnectorEntry): ConnectorEntryView => ({
    id: entry.id,
    source: entry.source.id,
    scope: entry.scope,
  })
  const mcpOperations = createMcpOperations({
    hub: runtime.hub,
    repository,
    gateway: runtime.connections.gateway,
    fetch: mcpFetch,
    deadline: (ms) => AbortSignal.timeout(ms),
    now: Date.now,
    writeState: (entryId, state) => mcpSourceHandle.writeState(entryId, state),
    processFor: (target, entry, signal, lifetime) => {
      if (workspaceKind === undefined || target.kind !== workspaceKind.id) return undefined
      const capabilities = workspaceKind.capabilities(target)
      if (!capabilities.keys.includes("process")) return undefined
      return capabilities.open("process", {
        target,
        entry: mcpEntryView(entry),
        signal,
        lifetime,
      })
    },
    warn,
  })
  host.effect(
    () => () => {
      mcpOperations.dispose()
    },
    "connector-hub: mcp operations",
  )
  host.inject(["webServer"], (webCtx) => {
    const { webServer } = webCtx as unknown as WebServerServices
    webCtx.effect(
      () =>
        webServer.register({
          kind: "exact",
          path: CONNECTION_CALLBACK_PATH,
          resource: (request) => runtime.connections.callback(request),
        }),
      "connector-hub: OAuth callback route",
    )
  })
  host.provide(HUB_SERVICE, runtime.hub)

  host.inject(["typert"], (scoped) => {
    const { typert } = scoped as unknown as { readonly typert: TypertRegistry }
    scoped.effect(() => registerRemoteContract(typert), "connector-hub: Remote contract")
    const remoteCtx = scoped as unknown as Context
    new HubEntriesRemoteService(
      remoteCtx,
      createEntriesHandlers({
        hub: runtime.hub,
        insight: runtime.insight,
        choices: runtime.choices,
      }),
    )
    new HubAccountsRemoteService(remoteCtx, createAccountsHandlers(runtime.hub.accounts))
    new HubAsksRemoteService(remoteCtx, createAsksHandlers(runtime.asks))
    new HubMcpRemoteService(
      remoteCtx,
      createMcpHandlers({
        operations: mcpOperations,
        entry: (entryId) => repository.entry(entryId),
        state: (entryId) => repository.state(entryId),
        subscribe: (listener) => runtime.hub.entries.subscribe(listener),
        deadline: (ms) => AbortSignal.timeout(ms),
      }),
    )
    new HubInquiriesRemoteService(remoteCtx, createInquiriesHandlers(runtime.hub.inquiries))
  })

  host.effect(() => {
    const off = host.on("domain/changed", (change) => {
      if (change.domain === "workspace") workspaceChanged()
    })
    return () => {
      off()
    }
  }, "connector-hub: workspace changes")

  host.inject(["approval"], (scoped) => {
    const service = (scoped as unknown as { readonly approval: ApprovalService }).approval
    scoped.effect(() => {
      approvalService = service
      return () => {
        if (approvalService === service) approvalService = undefined
      }
    }, "connector-hub: approval service")
  })

  host.inject(["agents"], (scoped) => {
    const service = (scoped as unknown as { readonly agents: AgentsService }).agents
    scoped.effect(() => {
      agentsService = service
      return () => {
        if (agentsService === service) agentsService = undefined
      }
    }, "connector-hub: agents service")
  })

  host.inject(["fs"], (scoped) => {
    const service = (scoped as unknown as { readonly fs: WorkspaceFileReader }).fs
    scoped.effect(() => {
      fsService = service
      workspaceChanged()
      return () => {
        if (fsService === service) fsService = undefined
        workspaceChanged()
      }
    }, "connector-hub: host file system")
  })

  host.inject(["sandbox"], (scoped) => {
    const service = (scoped as unknown as { readonly sandbox: SandboxService }).sandbox
    scoped.effect(() => {
      sandbox = service
      workspaceChanged()
      return () => {
        if (sandbox === service) sandbox = undefined
        workspaceChanged()
      }
    }, "connector-hub: host sandbox")
  })

  host.inject(["sandboxPolicy"], (scoped) => {
    const service = (scoped as unknown as { readonly sandboxPolicy: SandboxPolicyService })
      .sandboxPolicy
    scoped.effect(() => {
      sandboxPolicy = service
      return () => {
        if (sandboxPolicy === service) sandboxPolicy = undefined
      }
    }, "connector-hub: host sandbox policy")
  })

  host.inject(["subprocess"], (scoped) => {
    const service = (scoped as unknown as { readonly subprocess: SubprocessService }).subprocess
    scoped.effect(() => {
      subprocessService = service
      workspaceChanged()
      let live = true
      void service.terminalEnvironment().then(
        (environment) => {
          if (!live) return
          shell = environment.platform
          workspaceChanged()
        },
        (error: unknown) => {
          if (live) {
            host.logger.warn(
              `connector-hub: could not read the shell of the subprocess service: ${String(error)}`,
            )
          }
        },
      )
      return () => {
        live = false
        if (subprocessService === service) subprocessService = undefined
        shell = undefined
        workspaceChanged()
      }
    }, "connector-hub: host subprocess")
  })

  host.inject(["attachments", "llm"], (scoped) => {
    const services = scoped as unknown as {
      readonly attachments: ImageServices["attachments"]
      readonly llm: ImageServices["llm"]
    }
    scoped.effect(() => {
      imageServices = { attachments: services.attachments, llm: services.llm }
      return () => {
        imageServices = undefined
      }
    }, "connector-hub: image services")
  })

  host.inject(["workspaceRegistry", "agents", "tools", "workingDirectory"], (scoped) => {
    const services = scoped as unknown as {
      readonly workspaceRegistry: WorkspaceDirectory
      readonly agents: AgentsService
      readonly tools: ToolsService
      readonly workingDirectory: WorkingDirectoryService
    }
    const workspaceRegistry = services.workspaceRegistry
    const agents = services.agents
    const workingDirectory = services.workingDirectory
    const writing = createWorkspaceWriting({
      sandbox: () => sandbox,
      processes: () =>
        subprocessService === undefined
          ? undefined
          : {
              spawn: (spec) => {
                if (subprocessService === undefined)
                  throw new Error("this host has no process service")
                return subprocessService.spawn(spec) as WorkspaceProcess
              },
            },
      shell: () => shell,
      policy(sessionId) {
        if (sandboxPolicy === undefined) {
          throw new Error("DSH's sandbox policy service is not available")
        }
        const agent = agents.get(sessionId)
        if (agent === undefined) throw new Error(`the session "${sessionId}" is not running`)
        return sandboxPolicy.resolve({ session: agent.session })
      },
      deadline: (ms) => AbortSignal.timeout(ms),
      canonicalPath: canonicalPathOf,
      usableWorkdir,
    })
    const workspaceOfSession = (sessionId: string): string | undefined =>
      workspaceRegistry.list().find((workspace) => workspace.sessionIds.includes(sessionId))?.id
    const workspacePlaces = (): WorkspacePlace[] => workspacePlacesOf(workspaceRegistry)
    const executionHostOf = (sessionId: string): string | undefined => {
      const agent = agents.get(sessionId)
      if (agent === undefined) return undefined
      return workingDirectory.host(agent.session)?.id
    }
    const targets = (): readonly WorkspaceTarget[] =>
      workspacePlaces().map(({ id, title, path }) => ({ id, title, path }))
    const kind = createWorkspaceKind({
      targets,
      workspace: (id) => targets().find((workspace) => workspace.id === id),
      subscribe: workspaceSubscribe,
      sessionLink: (sessionId) => {
        const agent = agents.get(sessionId)
        if (agent === undefined) return undefined
        return agent.session.header.origin === "subagent"
          ? { kind: "subagent", parent: agent.session.header.parentSession }
          : { kind: "root" }
      },
      workspaceOfSession,
      executionHostOf,
      readonlyFiles: () => fsService,
      writing,
      consents: runtime.consents,
      hash: hashOf,
      subprocess: () => subprocessService,
      maxDepth: 32,
    })
    const hostTools = new HostAgentTools()
    scoped.effect(() => {
      workspaceChanged()
      workspaceKind = kind
      const kindHandle = runtime.hub.registerTargetKind(kind)
      const included = services.tools.include(hostTools.entries)
      const offs = [
        scoped.on("agent/created", ({ agent }) => {
          hostTools.refresh(agent as unknown as Parameters<HostAgentTools["refresh"]>[0])
        }),
        scoped.on("agent/status", ({ agent, status }) => {
          if (status === "running")
            hostTools.refresh(agent as unknown as Parameters<HostAgentTools["refresh"]>[0])
        }),
        scoped.on("agent/disposed", ({ agent }) => {
          hostTools.forget(agent as unknown as Parameters<HostAgentTools["forget"]>[0])
        }),
        scoped.on("agent-preset/selected", (sessionId) => {
          const agent = agents.get(sessionId)
          if (agent !== undefined)
            hostTools.refresh(agent as unknown as Parameters<HostAgentTools["refresh"]>[0])
        }),
      ]
      for (const agent of agents.list())
        hostTools.refresh(agent as unknown as Parameters<HostAgentTools["refresh"]>[0])
      const mount: HostToolMount = {
        register: (definition, offered) => hostTools.register(definition, offered),
        batch: (work) => hostTools.batch(work),
        refreshAll: () => {
          hostTools.refreshAll()
        },
      }
      const unmount = runtime.mountHostSurface("workspace", mount, (sessionId, signal) => {
        const agent = agents.get(sessionId)
        return createImageCaller(
          {
            services: () => imageServices,
            route: () => {
              const current = agent?.model.current()
              return current === undefined
                ? undefined
                : { provider: current.provider, model: current.model }
            },
            newId: () => `img-${randomUUID().replaceAll("-", "").slice(0, 10)}`,
          },
          sessionId,
          signal,
        )
      })
      return () => {
        unmount()
        included()
        for (const off of offs) off()
        kindHandle.dispose()
        if (workspaceKind === kind) workspaceKind = undefined
        workspaceChanged()
      }
    }, "connector-hub: workspace target kind and host tools")
  })
}
