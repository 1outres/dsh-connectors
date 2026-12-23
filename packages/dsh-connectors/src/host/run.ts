import type {
  AnyConnectorDefinition,
  Capabilities,
  CapabilityKey,
  CapabilityScope,
  ConnectorCaller,
  ConnectorConnection,
  ConnectorContext,
  ConnectorEntryView,
  ConnectorRun,
  ConnectorSettingValues,
  ConnectorTrigger,
  ImageAdmission,
  ImageInput,
  TargetKind,
  TargetRef,
  TargetView,
} from "../contract"
import type { ConnectorAttachments } from "./attachments"
import type { ConnectionGateway } from "./connection-gateway"
import type { CompiledTool } from "./tools"

export interface ConnectorContextRequest {
  readonly kind: TargetKind
  readonly target: TargetView
  readonly entry: ConnectorEntryView
  readonly definition: AnyConnectorDefinition
  readonly settings: ConnectorSettingValues
  readonly allowed: readonly CapabilityKey[]
  readonly signal: AbortSignal
  readonly lifetime: AbortSignal
  readonly sessionId?: string
  readonly tool?: string
}

function capabilityOpener(
  request: ConnectorContextRequest,
  kind: TargetKind,
): ConnectorContext["capability"] {
  const opened = new Map<CapabilityKey, unknown>()
  const capabilities = kind.capabilities({ kind: request.target.kind, id: request.target.id })
  return <K extends CapabilityKey>(key: K): Capabilities[K] => {
    if (!request.allowed.includes(key)) {
      throw new Error(
        `capability "${key}" is not declared by "${request.definition.id}"` +
          (request.entry.connector === undefined ? "" : ` entry "${request.entry.id}"`),
      )
    }
    if (!capabilities.keys.includes(key)) {
      throw new Error(
        `the target "${request.target.kind}/${request.target.id}" has no "${key}" capability`,
      )
    }
    if (opened.has(key)) return opened.get(key) as Capabilities[K]
    const scope: CapabilityScope = {
      target: { kind: request.target.kind, id: request.target.id },
      entry: request.entry,
      signal: request.signal,
      lifetime: request.lifetime,
      ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId }),
      ...(request.tool === undefined ? {} : { tool: request.tool }),
    }
    const value = capabilities.open(key, scope)
    opened.set(key, value)
    return value as Capabilities[K]
  }
}

export function connectorContext(request: ConnectorContextRequest): ConnectorContext {
  const capability = capabilityOpener(request, request.kind)
  return {
    target: request.target,
    entry: request.entry,
    settings: request.settings,
    signal: request.signal,
    capability,
  }
}

export function capabilityKeys(
  definition: AnyConnectorDefinition,
  tool?: CompiledTool,
): readonly CapabilityKey[] {
  const keys = new Set<CapabilityKey>(definition.requires?.capabilities ?? [])
  for (const key of tool?.tool.requires ?? []) keys.add(key)
  return [...keys]
}

export interface RunPreparingDeps {
  readonly connections: ConnectionGateway
  readonly attachments: ConnectorAttachments
}

export interface RunRequest {
  readonly kind: TargetKind
  readonly target: TargetView
  readonly entry: ConnectorEntryView
  readonly definition: AnyConnectorDefinition
  readonly settings: ConnectorSettingValues
  readonly tool: CompiledTool
  readonly trigger: ConnectorTrigger
  readonly caller?: ConnectorCaller
  readonly sessionId?: string
  readonly account?: string
  readonly signal: AbortSignal
}

export interface PreparedRun {
  readonly run: ConnectorRun<unknown, unknown>
  readonly admittedImages: ReadonlySet<string>
  release(): Promise<void>
}

export interface ImageTracker {
  readonly caller?: ConnectorCaller
  readonly admitted: ReadonlySet<string>
}

export function trackImages(caller: ConnectorCaller | undefined): ImageTracker {
  if (caller === undefined) return { admitted: new Set() }
  const admitted = new Set<string>()
  return {
    admitted,
    caller: {
      sessionId: caller.sessionId,
      async admitImage(input: ImageInput): Promise<ImageAdmission> {
        const outcome = await caller.admitImage(input)
        if (outcome.ok) admitted.add(outcome.image.id)
        return outcome
      },
    },
  }
}

export async function prepareRun(
  deps: RunPreparingDeps,
  request: RunRequest,
): Promise<PreparedRun> {
  const targetRef: TargetRef = { kind: request.target.kind, id: request.target.id }
  const allowedDefinition = capabilityKeys(request.definition)
  let attachment: unknown
  if (request.definition.attachment !== undefined) {
    attachment = await deps.attachments.get(
      {
        target: targetRef,
        entryId: request.entry.id,
        connectorId: request.definition.id,
      },
      request.definition.attachment,
      (signal) =>
        connectorContext({
          kind: request.kind,
          target: request.target,
          entry: request.entry,
          definition: request.definition,
          settings: request.settings,
          allowed: allowedDefinition,
          signal,
          lifetime: signal,
          ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId }),
        }),
    )
  }
  let opened:
    | {
        readonly connection: ConnectorConnection<unknown>
        release(): Promise<void>
      }
    | undefined
  if (request.definition.accounts !== undefined && request.account !== undefined) {
    const result = await deps.connections.open(
      request.account,
      request.definition.accounts,
      request.signal,
    )
    if (!result.ok) throw new Error(result.reason.en)
    opened = result
  }
  const tracker = trackImages(request.caller)
  const lifetime = new AbortController()
  const capability = capabilityOpener(
    {
      kind: request.kind,
      target: request.target,
      entry: request.entry,
      definition: request.definition,
      settings: request.settings,
      allowed: capabilityKeys(request.definition, request.tool),
      signal: request.signal,
      lifetime: lifetime.signal,
      tool: request.tool.toolName,
      ...(request.sessionId === undefined ? {} : { sessionId: request.sessionId }),
    },
    request.kind,
  )
  const run: ConnectorRun<unknown, unknown> = {
    target: request.target,
    entry: request.entry,
    settings: request.settings,
    signal: request.signal,
    capability,
    trigger: request.trigger,
    ...(tracker.caller === undefined ? {} : { caller: tracker.caller }),
    ...(opened === undefined ? {} : { connection: opened.connection }),
    attachment,
  }
  return {
    run,
    admittedImages: tracker.admitted,
    async release() {
      lifetime.abort()
      if (opened !== undefined) await opened.release()
    },
  }
}
