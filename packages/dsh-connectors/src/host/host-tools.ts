import type { JsonSchemaNode, ToolDefinition } from "@deepseek-ai/dsh-tools"
import { ToolContextUnavailableError } from "@deepseek-ai/dsh-tools"
import type {
  ConnectorCaller,
  ConnectorJson,
  Disposer,
  TargetLookup,
  TargetRef,
  TargetSurface,
  ToolOutcome,
  ToolResult,
} from "../contract"
import type { HostToolAgent, HostToolAvailability } from "./agent-tools"
import type { TargetKindRegistry } from "./kinds"
import type { Offer, Pipeline } from "./pipeline"
import { hostOffers, surfaceToolOf } from "./surfaces"

type ContentBlocks = ReturnType<ToolDefinition["output"]["render"]>

export interface HostToolMount {
  register(definition: ToolDefinition, offered: HostToolAvailability): () => void
  batch(work: () => void): void
  refreshAll(): void
}

const OUTPUT_SCHEMA: JsonSchemaNode = {
  type: "object",
  additionalProperties: false,
  required: ["text"],
  properties: {
    text: { type: "string" },
    data: {},
    images: { type: "array", items: {} },
  },
}

const render = (_args: unknown, value: unknown): ContentBlocks => {
  const { text, images } = value as { readonly text: string; readonly images?: readonly object[] }
  return [
    { type: "text", text },
    ...(images ?? []).map((attachment) => ({ type: "image", attachment })),
  ] as ContentBlocks
}

export interface HostToolsDeps {
  readonly kindId: string
  readonly kinds: TargetKindRegistry
  readonly pipeline: Pick<Pipeline, "offers" | "call">
  readonly subscribe: (listener: () => void) => Disposer
  readonly tools: HostToolMount
  readonly caller?: (sessionId: string, signal: AbortSignal) => ConnectorCaller | undefined
}

function targetOf(
  kind: TargetSurface,
  sessionId: string,
):
  | { readonly ok: true; readonly target: TargetRef }
  | { readonly ok: false; readonly reason: string } {
  if (kind.kind !== "host") {
    return { ok: false, reason: "this target kind has no host surface" }
  }
  const lookup: TargetLookup = kind.targetOfSession(sessionId)
  switch (lookup.kind) {
    case "target":
      return { ok: true, target: lookup.target }
    case "refused":
      return { ok: false, reason: lookup.reason.en }
    case "none":
      return { ok: false, reason: "this session does not belong to a target of this kind" }
  }
}

function resultValue(outcome: ToolOutcome): {
  readonly text: string
  readonly data?: ConnectorJson
  readonly images?: ToolResult["images"]
} {
  switch (outcome.kind) {
    case "result":
      return {
        text: outcome.result.text ?? "",
        ...(outcome.result.data === undefined ? {} : { data: outcome.result.data }),
        ...(outcome.result.images === undefined ? {} : { images: outcome.result.images }),
      }
    case "pending":
      return { text: outcome.message }
    case "refused":
      throw new Error(outcome.reason)
  }
}

function definitionOf(offer: Offer, deps: HostToolsDeps): ToolDefinition {
  const surface = surfaceToolOf(offer)
  return {
    name: surface.name,
    description: surface.description,
    parameters: surface.inputSchema as Record<string, unknown>,
    output: { schema: OUTPUT_SCHEMA, render },
    async execute(args, exec): Promise<unknown> {
      if (exec.agent === undefined) {
        throw new ToolContextUnavailableError(`${offer.name} requires the calling Agent`)
      }
      const kind = deps.kinds.get(deps.kindId)
      if (kind === undefined) throw new Error(`${offer.name} is not available now`)
      const mapped = targetOf(kind.surface, exec.agent.id)
      if (!mapped.ok) throw new Error(mapped.reason)
      const caller = deps.caller?.(exec.agent.id, exec.signal)
      const outcome = await deps.pipeline.call({
        target: mapped.target,
        toolName: offer.name,
        args: args as ConnectorJson,
        sessionId: exec.agent.id,
        signal: exec.signal,
        ...(caller === undefined ? {} : { caller }),
      })
      return resultValue(outcome)
    },
  }
}

export function mountHostSurface(deps: HostToolsDeps): () => void {
  const kind = deps.kinds.get(deps.kindId)
  if (kind === undefined)
    throw new Error(`connector-hub: target kind "${deps.kindId}" is not registered`)
  if (kind.surface.kind !== "host") {
    throw new Error(`connector-hub: target kind "${deps.kindId}" has no host surface`)
  }
  const id = kind.id
  const surface = kind.surface
  const registered = new Map<string, { readonly offer: Offer; readonly dispose: () => void }>()
  const signatureOf = (offer: Offer) =>
    JSON.stringify([offer.description, offer.inputSchema, offer.readOnly, offer.mayAsk])
  const offered = (agent: HostToolAgent): ReadonlySet<string> => {
    const mapped = targetOf(surface, agent.id)
    if (!mapped.ok) return new Set()
    return new Set(deps.pipeline.offers(mapped.target).map((offer) => offer.name))
  }
  const sync = () => {
    const wanted = new Map(hostOffers(deps, id).map((offer) => [offer.name, offer]))
    let changed = false
    deps.tools.batch(() => {
      for (const [name, entry] of [...registered]) {
        const next = wanted.get(name)
        if (next !== undefined && signatureOf(next) === signatureOf(entry.offer)) continue
        entry.dispose()
        registered.delete(name)
        changed = true
      }
      for (const [name, offer] of wanted) {
        if (registered.has(name)) continue
        const dispose = deps.tools.register(definitionOf(offer, deps), offered)
        registered.set(name, { offer, dispose })
        changed = true
      }
    })
    if (!changed) deps.tools.refreshAll()
  }
  sync()
  const off = deps.subscribe(sync)
  return () => {
    off()
    for (const entry of registered.values()) entry.dispose()
    registered.clear()
  }
}
