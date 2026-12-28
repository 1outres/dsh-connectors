import type {
  Disposer,
  SurfaceCall,
  SurfaceTool,
  TargetRef,
  TargetSurfaceView,
  ToolOutcome,
} from "../contract"
import { MAY_ASK } from "../shared/approval"
import type { TargetKindRegistry } from "./kinds"
import type { Memo } from "./memo"
import type { Offer, Pipeline } from "./pipeline"

export function surfaceToolOf(offer: Offer): SurfaceTool {
  return {
    name: offer.name,
    entry: offer.entryId,
    description: offer.mayAsk ? `${offer.description} ${MAY_ASK}` : offer.description,
    inputSchema: offer.inputSchema,
    readOnly: offer.readOnly,
    mayAsk: offer.mayAsk,
  }
}

function signatureOf(tools: readonly SurfaceTool[]): string {
  return JSON.stringify(
    tools.map((tool) => [
      tool.name,
      tool.entry,
      tool.description,
      tool.inputSchema,
      tool.readOnly,
      tool.mayAsk,
    ]),
  )
}

export interface SurfaceDeps {
  readonly kinds: TargetKindRegistry
  readonly pipeline: Pick<Pipeline, "offers" | "call">
  readonly subscribe: (listener: () => void) => Disposer
  readonly memo: Memo
}

export function createTargetSurface(deps: SurfaceDeps, target: TargetRef): TargetSurfaceView {
  const kind = deps.kinds.get(target.kind)
  if (kind === undefined) {
    throw new Error(`connector-hub: target kind "${target.kind}" is not registered`)
  }
  if (kind.surface.kind !== "self") {
    throw new Error(
      `connector-hub: target kind "${target.kind}" has a host surface; the hub registers its tools`,
    )
  }
  const tools = (sessionClass?: string): readonly SurfaceTool[] =>
    deps.memo.get(`surface:${JSON.stringify([target.kind, target.id, sessionClass ?? null])}`, () =>
      deps.pipeline.offers(target, sessionClass).map(surfaceToolOf),
    )
  return {
    tools,
    call(call: SurfaceCall): Promise<ToolOutcome> {
      return deps.pipeline.call({
        target,
        toolName: call.toolName,
        args: call.args,
        sessionId: call.sessionId,
        ...(call.sessionClass === undefined ? {} : { sessionClass: call.sessionClass }),
        signal: call.signal,
        ...(call.caller === undefined ? {} : { caller: call.caller }),
      })
    },
    subscribe(listener) {
      let current = signatureOf(tools())
      const off = deps.subscribe(() => {
        const next = signatureOf(tools())
        if (next === current) return
        current = next
        listener()
      })
      return () => {
        off()
      }
    },
  }
}

export function hostOffers(
  deps: Pick<SurfaceDeps, "kinds" | "pipeline">,
  kindId: string,
): readonly Offer[] {
  const kind = deps.kinds.get(kindId)
  if (kind === undefined)
    throw new Error(`connector-hub: target kind "${kindId}" is not registered`)
  if (kind.surface.kind !== "host") {
    throw new Error(`connector-hub: target kind "${kindId}" has no host surface`)
  }
  const merged = new Map<string, Offer>()
  for (const target of deps.kinds.views(kindId)) {
    for (const offer of deps.pipeline.offers({ kind: target.kind, id: target.id })) {
      const previous = merged.get(offer.name)
      if (previous === undefined) {
        merged.set(offer.name, offer)
      } else if (offer.mayAsk && !previous.mayAsk) {
        merged.set(offer.name, { ...previous, mayAsk: true })
      }
    }
  }
  return [...merged.values()]
}
