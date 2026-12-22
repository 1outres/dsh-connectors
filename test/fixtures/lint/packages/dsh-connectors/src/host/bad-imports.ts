import { readFileSync } from "node:fs"
import { randomUUID } from "node:crypto"
import type { View } from "../client/view"

export const all = [readFileSync, randomUUID, (view: View) => view]
