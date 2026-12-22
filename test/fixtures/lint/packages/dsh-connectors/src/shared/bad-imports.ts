import { join } from "node:path"
import type { Context } from "@deepseek-ai/cordis"
import type { HostThing } from "../host/thing"

export type All = [number, Context, HostThing]
export const all = [join, 1]
