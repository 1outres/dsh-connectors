import type { AskView } from "../../shared/hub-views"
import { canonicalJson, isConnectorJson } from "../../shared/json"
import type { ChatSnapshotView, ChatToolBlock } from "../dsh"

export interface StartedCall {
  readonly name: string
  readonly argsRaw: string
}

function startedIn(block: ChatToolBlock, callId: string): StartedCall | undefined {
  if (block.callId === callId) {
    return "phase" in block && block.phase === "start"
      ? { name: block.name, argsRaw: block.argsRaw }
      : undefined
  }
  for (const child of block.subCalls) {
    const found = startedIn(child, callId)
    if (found !== undefined) return found
  }
  return undefined
}

export function startedCallOf(snapshot: ChatSnapshotView, callId: string): StartedCall | undefined {
  for (const node of snapshot.nodes.values()) {
    if (node.kind !== "tool-call") continue
    const root = (node.data as { readonly root: ChatToolBlock }).root
    const found = startedIn(root, callId)
    if (found !== undefined) return found
  }
  return undefined
}

function parsedArgs(argsRaw: string): string | undefined {
  try {
    const value: unknown = JSON.parse(argsRaw)
    return isConnectorJson(value) ? canonicalJson(value) : undefined
  } catch {
    return undefined
  }
}

export function askOf(
  asks: readonly AskView[],
  call: StartedCall | undefined,
): AskView | undefined {
  if (call === undefined) return undefined
  const args = parsedArgs(call.argsRaw)
  if (args === undefined) return undefined
  return asks.find((ask) => ask.toolName === call.name && canonicalJson(ask.args) === args)
}
