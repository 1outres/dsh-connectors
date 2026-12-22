import { join } from "node:path"
import type { HostThing } from "../host/thing"

export type All = [HostThing, number]
export const all = [join, 1]
