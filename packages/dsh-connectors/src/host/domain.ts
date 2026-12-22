import { z } from "zod"
import {
  type ConnectorEntry,
  type ConnectorJson,
  PERMISSIONS,
  type TargetOverride,
  type TargetRef,
} from "../contract"

const permissionSchema = z.enum(PERMISSIONS)
const settingValueSchema = z.union([z.string(), z.number(), z.boolean()])
const settingsSchema = z.record(z.string(), settingValueSchema)
const targetRefSchema = z.strictObject({
  kind: z.string().min(1),
  id: z.string().min(1),
})
const scopeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("global") }),
  z.strictObject({ kind: z.literal("target"), target: targetRefSchema }),
])

export const entryRecordSchema: z.ZodType<ConnectorEntry> = z.strictObject({
  id: z.string().min(1),
  source: z.strictObject({
    id: z.string().min(1),
    input: z.json(),
  }),
  scope: scopeSchema,
  base: z.strictObject({
    accounts: z.array(z.string()),
    settings: settingsSchema,
    permissions: z.record(z.string(), permissionSchema),
  }),
  initially: z.record(z.string(), z.boolean()),
  createdAt: z.number().int().nonnegative(),
})

export interface EntryStateRecord {
  readonly entryId: string
  readonly state: ConnectorJson
}

export const entryStateRecordSchema: z.ZodType<EntryStateRecord> = z.strictObject({
  entryId: z.string().min(1),
  state: z.json(),
})

const toolPermissionOverrideSchema = z.strictObject({
  permission: permissionSchema.optional(),
  accounts: z.record(z.string(), permissionSchema).optional(),
})

const overrideSchema = z.strictObject({
  enabled: z.boolean().optional(),
  accounts: z.array(z.string()).optional(),
  settings: settingsSchema.optional(),
  permissions: z.record(z.string(), toolPermissionOverrideSchema).optional(),
})

export interface EntryOverrideRecord {
  readonly target: TargetRef
  readonly entryId: string
  readonly override: TargetOverride
}

export const entryOverrideRecordSchema: z.ZodType<EntryOverrideRecord> = z.strictObject({
  target: targetRefSchema,
  entryId: z.string().min(1),
  override: overrideSchema,
})

export const CONNECTORS_DOMAIN = {
  name: "dsh_connectors",
  version: 1,
  tables: {
    entries: { valueSchema: entryRecordSchema },
    entry_states: { valueSchema: entryStateRecordSchema },
    overrides: { valueSchema: entryOverrideRecordSchema },
  },
} as const
