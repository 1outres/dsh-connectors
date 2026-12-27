import { toolsFor } from "../../../mail/library"
import type { CloudflareAccess } from "../access"
import { UNTRUSTED } from "../model/text"

export const { tool } = toolsFor<CloudflareAccess>()

export { UNTRUSTED }

export const READ_PERMISSION = { default: "allow" } as const
export const ASK_PERMISSION = { default: "ask" } as const

export const pageParameter = {
  type: "integer",
  description: "Page number; default 1.",
} as const

export function perPageParameter(max: number, byDefault: number, min = 1) {
  return {
    type: "integer",
    description: `${min} to ${max}; default ${byDefault}.`,
  } as const
}
