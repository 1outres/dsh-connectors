import { bounded, toolsFor } from "../../../mail/library"
import type { MatrixAccess } from "../access"

export const { tool } = toolsFor<MatrixAccess>()

export const LIST_RESULT_CHARS = 64_000
export const READ_RESULT_CHARS = 100_000
export const MESSAGE_BODY_CHARS = 20_000
export const SEARCH_SNIPPET_CHARS = 500
export const THREAD_SNIPPET_CHARS = 200

export function pageOf(
  value: { readonly limit?: number; readonly offset?: number },
  defaults: { readonly limit: number; readonly max: number },
): { readonly limit: number; readonly offset: number } {
  return {
    limit: bounded(value.limit, 1, defaults.max, defaults.limit, "limit"),
    offset: bounded(value.offset, 0, Number.MAX_SAFE_INTEGER, 0, "offset"),
  }
}

export function limitOf(value: number | undefined, byDefault: number, max: number): number {
  return bounded(value, 1, max, byDefault, "limit")
}

export function relationOfArgs(
  replyTo: string | undefined,
  threadRoot: string | undefined,
): Record<string, unknown> | undefined {
  if (threadRoot !== undefined) {
    return {
      rel_type: "m.thread",
      event_id: threadRoot,
      ...(replyTo === undefined
        ? {}
        : { is_falling_back: false, "m.in_reply_to": { event_id: replyTo } }),
    }
  }
  if (replyTo !== undefined) return { "m.in_reply_to": { event_id: replyTo } }
  return undefined
}
