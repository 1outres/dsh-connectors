import type {
  ConnectorAttachment,
  ConnectorAttachmentSource,
  ConnectorContext,
  ConnectorPreparation,
  ProcessHandle,
  ProcessSpawn,
  ProcessSpec,
} from "../contract"
import type { McpHttpTransport, McpServerInput, McpStdioTransport } from "../shared/mcp-server"
import { type McpPinnedTool, mcpToolSignature } from "../shared/mcp-tools"
import {
  type McpSecretValues,
  mcpHttpAccessOf,
  mcpOAuthAccessOf,
  mcpOAuthSender,
  mcpSecretAccessOf,
} from "./auth"
import {
  MCP_CALL_TIMEOUT_MS,
  MCP_CHANGED_TOOLS_TEXT,
  MCP_CLIENT_INFO,
  MCP_LIST_TIMEOUT_MS,
  MCP_MAX_LINE_BYTES,
  MCP_MAX_RESPONSE_BYTES,
  MCP_SETUP_STDERR_TAIL_BYTES,
  MCP_SETUP_TIMEOUT_MS,
  MCP_START_TIMEOUT_MS,
  MCP_STDERR_TAIL_BYTES,
} from "./constants"
import { createMcpFetchSender, type McpFetch } from "./fetch"
import { createHttpTransport, type McpHttpSender, McpSessionExpiredError } from "./http"
import type { McpCallResult, McpTool } from "./protocol"
import {
  redactFailure,
  redactionsOf,
  redactMcpResult,
  redactorOf,
  type SecretRedactor,
  wipeRedactions,
} from "./redaction"
import { type McpSession, openMcpSession } from "./session"
import { createStdioTransport } from "./stdio"
import { mcpToolsMatch } from "./tools"

export interface McpToolCallRequest {
  readonly accountId?: string
  readonly access: unknown
  readonly expected: readonly McpPinnedTool[]
  readonly mcpName: string
  readonly args: object
  readonly signal: AbortSignal
}

export interface McpToolCallOutcome {
  readonly result: McpCallResult
  readonly restarted: boolean
}

export interface McpAttachmentValue {
  call(request: McpToolCallRequest): Promise<McpToolCallOutcome>
  close(): Promise<void>
}

export interface McpPoolDeps {
  readonly deadline: (ms: number) => AbortSignal
  readonly warn: (message: string) => void
  readonly markChanged?: (entryId: string) => Promise<void>
}

export interface McpHttpAttachmentOptions extends McpPoolDeps {
  readonly server: McpServerInput
  readonly fetch: McpFetch
}

export interface McpStdioAttachmentOptions extends McpPoolDeps {
  readonly serverId: string
  readonly transport: McpStdioTransport
}

export interface McpStdioPreparationOptions extends McpPoolDeps {
  readonly serverId: string
  readonly transport: McpStdioTransport
  readonly expected: readonly McpPinnedTool[]
  readonly openAccount?: (context: ConnectorContext) => Promise<McpAccountValues>
}

export interface McpAccountValues {
  readonly values: McpSecretValues
  release(): Promise<void>
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const tail = (text: string, max: number): string => {
  const trimmed = text.trim()
  return trimmed.length <= max ? trimmed : trimmed.slice(-max)
}

const serverInput = (server: McpServerInput): McpHttpTransport => {
  if (server.transport.kind !== "http") throw new Error("this MCP server is not an HTTP server")
  return server.transport
}

function withHeaders(sender: McpHttpSender, headers: Readonly<Record<string, string>>) {
  return {
    send: (request: Parameters<McpHttpSender["send"]>[0]) =>
      sender.send({ ...request, headers: { ...headers, ...request.headers } }),
  }
}

export function mcpHttpSenderOf(
  server: McpServerInput,
  access: unknown,
  fetch: McpFetch,
  deadline: (ms: number) => AbortSignal,
): McpHttpSender {
  const transport = serverInput(server)
  const base = createMcpFetchSender({
    fetch,
    url: transport.url,
    ...(transport.headers === undefined ? {} : { headers: transport.headers }),
    maxResponseBytes: MCP_MAX_RESPONSE_BYTES,
    deadline,
  })
  switch (server.auth.kind) {
    case "none":
      if (access !== undefined) {
        throw new Error("this MCP server needs no account, but an account was given")
      }
      return base
    case "oauth":
      return mcpOAuthSender(mcpOAuthAccessOf(access), base)
    case "header": {
      const sender = mcpHttpAccessOf(access).sender
      return transport.headers === undefined ? sender : withHeaders(sender, transport.headers)
    }
  }
}

interface HttpEntry {
  readonly key: string
  readonly holder: { sender: McpHttpSender }
  readonly session: McpSession
  expected?: readonly McpPinnedTool[]
  signature?: string
}

export function mcpHttpAttachment(
  options: McpHttpAttachmentOptions,
): ConnectorAttachmentSource<McpAttachmentValue> {
  return {
    async open(context): Promise<ConnectorAttachment<McpAttachmentValue>> {
      const value = createHttpPool(options, context.entry.id, context.signal)
      return { value, dispose: () => value.close() }
    },
  }
}

function createHttpPool(
  options: McpHttpAttachmentOptions,
  entryId: string,
  lifetime: AbortSignal,
): McpAttachmentValue {
  const entries = new Map<string, HttpEntry>()
  const opening = new Map<string, Promise<HttpEntry>>()
  let closed = false

  const reportChanged = async (): Promise<void> => {
    try {
      await options.markChanged?.(entryId)
    } catch (error) {
      options.warn(
        `connector-hub: could not record that an MCP server changed: ${messageOf(error)}`,
      )
    }
  }

  const drop = async (entry: HttpEntry): Promise<void> => {
    if (entries.get(entry.key) !== entry) return
    entries.delete(entry.key)
    try {
      await entry.session.close()
    } catch (error) {
      options.warn(`connector-hub: could not close an MCP session: ${messageOf(error)}`)
    }
  }

  const verify = async (
    entry: HttpEntry,
    expected: readonly McpPinnedTool[],
    signal: AbortSignal,
  ): Promise<void> => {
    const tools = await entry.session.listTools(signal)
    if (!mcpToolsMatch(options.server.id, expected, tools)) {
      await reportChanged()
      throw new Error(MCP_CHANGED_TOOLS_TEXT)
    }
    entry.expected = expected
    entry.signature = mcpToolSignature(expected)
  }

  const refresh = async (entry: HttpEntry): Promise<void> => {
    if (entry.expected === undefined) return
    const tools = await entry.session.listTools(lifetime)
    if (mcpToolsMatch(options.server.id, entry.expected, tools)) return
    await reportChanged()
    await drop(entry)
  }

  const openEntry = async (
    key: string,
    sender: McpHttpSender,
    expected: readonly McpPinnedTool[],
    signal: AbortSignal,
  ): Promise<HttpEntry> => {
    if (closed) throw new Error("the MCP server is no longer registered")
    const holder = { sender }
    const transport = createHttpTransport({
      sender: { send: (request) => holder.sender.send(request) },
      maxResponseBytes: MCP_MAX_RESPONSE_BYTES,
      timeoutMs: MCP_CALL_TIMEOUT_MS,
    })
    const session = await openMcpSession({
      transport,
      deadline: options.deadline,
      clientInfo: MCP_CLIENT_INFO,
      timeouts: { start: MCP_START_TIMEOUT_MS, list: MCP_LIST_TIMEOUT_MS },
      signal: AbortSignal.any([lifetime, signal]),
    })
    const entry: HttpEntry = { key, holder, session }
    try {
      session.onToolsChanged(() => {
        void refresh(entry).catch((error: unknown) => {
          options.warn(
            `connector-hub: could not read the tools of an MCP server again: ${messageOf(error)}`,
          )
        })
      })
      await verify(entry, expected, signal)
      if (closed) throw new Error("the MCP server is no longer registered")
      entries.set(key, entry)
      return entry
    } catch (error) {
      try {
        await session.close()
      } catch (failure) {
        options.warn(`connector-hub: could not close an MCP session: ${messageOf(failure)}`)
      }
      throw error
    }
  }

  const entryFor = async (
    request: McpToolCallRequest,
    sender: McpHttpSender,
  ): Promise<HttpEntry> => {
    const key = request.accountId ?? ""
    const existing = entries.get(key)
    if (existing !== undefined) return existing
    const pending = opening.get(key)
    if (pending !== undefined) return pending
    const started = openEntry(key, sender, request.expected, request.signal)
    opening.set(key, started)
    try {
      return await started
    } finally {
      if (opening.get(key) === started) opening.delete(key)
    }
  }

  const call = async (request: McpToolCallRequest): Promise<McpToolCallOutcome> => {
    if (closed) throw new Error("the MCP server is no longer registered")
    const sender = mcpHttpSenderOf(options.server, request.access, options.fetch, options.deadline)
    let entry = await entryFor(request, sender)
    entry.holder.sender = sender
    if (entry.signature !== mcpToolSignature(request.expected)) {
      await verify(entry, request.expected, request.signal)
    }
    try {
      const result = await entry.session.callTool(request.mcpName, request.args, {
        timeoutMs: MCP_CALL_TIMEOUT_MS,
        signal: request.signal,
      })
      return { result, restarted: false }
    } catch (error) {
      if (!(error instanceof McpSessionExpiredError)) throw error
      await drop(entry)
      entry = await entryFor(request, sender)
      entry.holder.sender = sender
      if (entry.signature !== mcpToolSignature(request.expected)) {
        await verify(entry, request.expected, request.signal)
      }
      const result = await entry.session.callTool(request.mcpName, request.args, {
        timeoutMs: MCP_CALL_TIMEOUT_MS,
        signal: request.signal,
      })
      return { result, restarted: false }
    }
  }

  return {
    call,
    async close() {
      if (closed) return
      closed = true
      const all = [...entries.values()]
      entries.clear()
      await Promise.all(
        all.map(async (entry) => {
          try {
            await entry.session.close()
          } catch (error) {
            options.warn(`connector-hub: could not close an MCP session: ${messageOf(error)}`)
          }
        }),
      )
    },
  }
}

function processSpecOf(
  transport: McpStdioTransport,
  env: Readonly<Record<string, string>> = transport.env,
): ProcessSpec {
  return {
    argv: [transport.command, ...transport.args],
    ...(transport.cwd === undefined ? {} : { cwd: transport.cwd }),
    env: { ...env },
  }
}

const decoder = new TextDecoder()

async function withAccountEnv<T>(
  transport: McpStdioTransport,
  values: McpSecretValues,
  work: (spec: ProcessSpec) => Promise<T>,
): Promise<T> {
  const env: Record<string, string> = { ...transport.env }
  const names = transport.accountEnv
  const step = async (index: number): Promise<T> => {
    const name = names[index]
    if (name === undefined) {
      try {
        return await work(processSpecOf(transport, env))
      } finally {
        for (const key of names) delete env[key]
      }
    }
    const value = values[name]
    if (value === undefined) throw new Error(`the account has no value for "${name}"`)
    return value.use(async (bytes) => {
      env[name] = decoder.decode(bytes)
      return step(index + 1)
    })
  }
  return step(0)
}

interface StdioEntry {
  readonly key: string
  readonly handle: ProcessHandle
  readonly transport: ReturnType<typeof createStdioTransport>
  readonly session: McpSession
  readonly redact: SecretRedactor
  readonly wipe: () => void
  expected?: readonly McpPinnedTool[]
  signature?: string
  alive: boolean
}

export function mcpStdioAttachment(
  options: McpStdioAttachmentOptions,
): ConnectorAttachmentSource<McpAttachmentValue> {
  return {
    async open(context): Promise<ConnectorAttachment<McpAttachmentValue>> {
      const process = context.capability("process")
      const value = createStdioPool(options, process, context.entry.id, context.signal)
      return { value, dispose: () => value.close() }
    },
  }
}

function createStdioPool(
  options: McpStdioAttachmentOptions,
  process: ProcessSpawn,
  entryId: string,
  lifetime: AbortSignal,
): McpAttachmentValue {
  const entries = new Map<string, StdioEntry>()
  const opening = new Map<string, Promise<StdioEntry>>()
  let closed = false

  const reportChanged = async (): Promise<void> => {
    try {
      await options.markChanged?.(entryId)
    } catch (error) {
      options.warn(
        `connector-hub: could not record that an MCP server changed: ${messageOf(error)}`,
      )
    }
  }

  const stopEntry = async (entry: StdioEntry): Promise<void> => {
    entry.alive = false
    entry.handle.terminate()
    entry.wipe()
    try {
      await entry.transport.close()
    } catch (error) {
      options.warn(`connector-hub: could not close an MCP server: ${messageOf(error)}`)
    }
  }

  const verify = async (
    entry: StdioEntry,
    expected: readonly McpPinnedTool[],
    signal: AbortSignal,
  ): Promise<void> => {
    const tools = await entry.session.listTools(signal).catch(async (error: unknown) => {
      throw await redactFailure(error, entry.redact)
    })
    if (!mcpToolsMatch(options.serverId, expected, tools)) {
      await reportChanged()
      throw new Error(MCP_CHANGED_TOOLS_TEXT)
    }
    entry.expected = expected
    entry.signature = mcpToolSignature(expected)
  }

  const refresh = async (entry: StdioEntry): Promise<void> => {
    if (entry.expected === undefined) return
    const tools = await entry.session.listTools(lifetime).catch(async (error: unknown) => {
      throw await redactFailure(error, entry.redact)
    })
    if (mcpToolsMatch(options.serverId, entry.expected, tools)) return
    await reportChanged()
    await stopEntry(entry)
    entries.delete(entry.key)
  }

  const start = async (key: string, access: unknown): Promise<StdioEntry> => {
    if (closed) throw new Error("the MCP server is no longer registered")
    const values = options.transport.accountEnv.length === 0 ? {} : mcpSecretAccessOf(access).values
    const redactions = redactionsOf(options.transport.accountEnv, values)
    const redact = redactorOf(redactions)
    const wipe = () => wipeRedactions(redactions)
    let handle: ProcessHandle
    try {
      handle = await withAccountEnv(options.transport, values, async (spec) => {
        const review = process.review(spec)
        if (review.kind === "consent") throw new Error(review.reason.en)
        return process.spawn(spec, lifetime)
      })
    } catch (error) {
      wipe()
      throw await redactFailure(error, redact)
    }
    const transport = createStdioTransport(handle, { maxLineBytes: MCP_MAX_LINE_BYTES })
    let session: McpSession
    try {
      session = await openMcpSession({
        transport,
        deadline: options.deadline,
        clientInfo: MCP_CLIENT_INFO,
        timeouts: { start: MCP_START_TIMEOUT_MS, list: MCP_LIST_TIMEOUT_MS },
        signal: lifetime,
      })
    } catch (error) {
      handle.terminate()
      const stderr = await redact(tail(handle.stderr(), MCP_STDERR_TAIL_BYTES))
      const reason = await redact(messageOf(error))
      wipe()
      throw new Error(
        `the MCP server did not start: ${reason}${stderr === "" ? "" : ` (${stderr})`}`,
      )
    }
    const entry: StdioEntry = {
      key,
      handle,
      transport,
      session,
      redact,
      wipe,
      alive: true,
      expected: undefined,
      signature: undefined,
    }
    void handle.done
      .then(
        () => {
          entry.alive = false
        },
        () => {
          entry.alive = false
        },
      )
      .catch(() => {})
    session.onToolsChanged(() => {
      void refresh(entry).catch((error: unknown) => {
        options.warn(
          `connector-hub: could not read the tools of an MCP server again: ${messageOf(error)}`,
        )
      })
    })
    if (closed) {
      await stopEntry(entry)
      throw new Error("the MCP server is no longer registered")
    }
    entries.set(key, entry)
    return entry
  }

  const call = async (request: McpToolCallRequest): Promise<McpToolCallOutcome> => {
    if (closed) throw new Error("the MCP server is no longer registered")
    const key = request.accountId ?? ""
    let restarted = false
    let entry = entries.get(key)
    if (entry !== undefined && !entry.alive) {
      entries.delete(key)
      await stopEntry(entry)
      entry = undefined
      restarted = true
    }
    if (entry === undefined) {
      let pending = opening.get(key)
      if (pending === undefined) {
        pending = start(key, request.access)
        opening.set(key, pending)
      }
      try {
        entry = await pending
      } finally {
        if (opening.get(key) === pending) opening.delete(key)
      }
      if (closed) {
        await stopEntry(entry)
        throw new Error("the MCP server is no longer registered")
      }
    }
    if (entry.signature !== mcpToolSignature(request.expected)) {
      await verify(entry, request.expected, request.signal)
    }
    try {
      const result = await entry.session.callTool(request.mcpName, request.args, {
        timeoutMs: MCP_CALL_TIMEOUT_MS,
        signal: request.signal,
      })
      return { result: await redactMcpResult(result, entry.redact), restarted }
    } catch (error) {
      throw await redactFailure(error, entry.redact)
    }
  }

  return {
    call,
    async close() {
      if (closed) return
      closed = true
      const all = [...entries.values()]
      entries.clear()
      await Promise.all(all.map((entry) => stopEntry(entry)))
    },
  }
}

async function runSetup(
  process: ProcessSpawn,
  transport: McpStdioTransport,
  signal: AbortSignal,
  deadline: (ms: number) => AbortSignal,
): Promise<void> {
  const setup = transport.setup
  if (setup === undefined) return
  const spec: ProcessSpec = {
    argv: ["bash", "-lc", setup],
    ...(transport.cwd === undefined ? {} : { cwd: transport.cwd }),
    env: transport.env,
  }
  const review = process.review(spec)
  if (review.kind === "consent") throw new Error(review.reason.en)
  const handle = await process.spawn(
    spec,
    AbortSignal.any([signal, deadline(MCP_SETUP_TIMEOUT_MS)]),
  )
  void (async () => {
    for await (const _chunk of handle.stdout) {
    }
  })().catch(() => {})
  const outcome = await handle.done
  if (outcome.exitCode === 0 && outcome.signal === null) return
  const status = outcome.signal === null ? `exit ${outcome.exitCode}` : `signal ${outcome.signal}`
  const stderr = tail(handle.stderr(), MCP_SETUP_STDERR_TAIL_BYTES)
  throw new Error(
    `the setup of ${transport.command} failed (${status})${stderr === "" ? "" : `: ${stderr}`}`,
  )
}

export interface McpStdioToolListOptions {
  readonly process: ProcessSpawn
  readonly transport: McpStdioTransport
  readonly values: McpSecretValues
  readonly deadline: (ms: number) => AbortSignal
  readonly signal: AbortSignal
  readonly progress?: (step: string) => void
  readonly warn?: (message: string) => void
}

export async function mcpStdioToolList(
  options: McpStdioToolListOptions,
): Promise<readonly McpTool[]> {
  const redactions = redactionsOf(options.transport.accountEnv, options.values)
  const redact = redactorOf(redactions)
  try {
    if (options.transport.setup !== undefined && options.process.location === "isolated") {
      options.progress?.("running the setup")
      await runSetup(options.process, options.transport, options.signal, options.deadline)
    }
    options.progress?.("starting the MCP server")
    const handle = await withAccountEnv(options.transport, options.values, async (spec) => {
      const review = options.process.review(spec)
      if (review.kind === "consent") throw new Error(review.reason.en)
      return options.process.spawn(spec, options.signal)
    })
    const transport = createStdioTransport(handle, { maxLineBytes: MCP_MAX_LINE_BYTES })
    let session: McpSession
    try {
      session = await openMcpSession({
        transport,
        deadline: options.deadline,
        clientInfo: MCP_CLIENT_INFO,
        timeouts: { start: MCP_START_TIMEOUT_MS, list: MCP_LIST_TIMEOUT_MS },
        signal: options.signal,
      })
    } catch (error) {
      handle.terminate()
      const stderr = await redact(tail(handle.stderr(), MCP_STDERR_TAIL_BYTES))
      const reason = await redact(messageOf(error))
      throw new Error(
        `the MCP server did not start: ${reason}${stderr === "" ? "" : ` (${stderr})`}`,
      )
    }
    try {
      return await session.listTools(options.signal).catch(async (error: unknown) => {
        throw await redactFailure(error, redact)
      })
    } finally {
      try {
        await session.close()
      } catch (error) {
        options.warn?.(`connector-hub: could not close an MCP server: ${messageOf(error)}`)
      }
      handle.terminate()
    }
  } catch (error) {
    throw await redactFailure(error, redact)
  } finally {
    wipeRedactions(redactions)
  }
}

export function mcpStdioPreparation(options: McpStdioPreparationOptions): ConnectorPreparation {
  return {
    ...(options.transport.setup === undefined
      ? {}
      : {
          hint: {
            en: "The setup command runs only in an isolated target. On the Host it is not run.",
            ja: "setup コマンドは隔離された使い手でだけ実行されます。Host では実行されません。",
          },
        }),
    async prepare(context: ConnectorContext, progress) {
      const process = context.capability("process")
      const account: McpAccountValues =
        options.transport.accountEnv.length === 0
          ? { values: {}, release: async () => {} }
          : await openAccountValues(options, context)
      try {
        const tools = await mcpStdioToolList({
          process,
          transport: options.transport,
          values: account.values,
          deadline: options.deadline,
          signal: context.signal,
          progress,
          warn: options.warn,
        })
        if (!mcpToolsMatch(options.serverId, options.expected, tools)) {
          try {
            await options.markChanged?.(context.entry.id)
          } catch (error) {
            options.warn(
              `connector-hub: could not record that an MCP server changed: ${messageOf(error)}`,
            )
          }
          throw new Error(MCP_CHANGED_TOOLS_TEXT)
        }
      } finally {
        await account.release()
      }
    },
  }
}

async function openAccountValues(
  options: McpStdioPreparationOptions,
  context: ConnectorContext,
): Promise<McpAccountValues> {
  if (options.openAccount === undefined) {
    throw new Error("this MCP server needs an account, but no way to open one was given")
  }
  return options.openAccount(context)
}
