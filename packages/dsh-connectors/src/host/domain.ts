import { z } from "zod"
import {
  type ConnectorEntry,
  type ConnectorJson,
  type ConnectorPreview,
  PERMISSIONS,
  SETTING_PICK_MODES,
  type TargetOverride,
  type TargetRef,
} from "../contract"

const permissionSchema = z.enum(PERMISSIONS)
const settingPicksSchema = z.strictObject({
  mode: z.enum(SETTING_PICK_MODES),
  level: z.string(),
  picks: z.array(
    z.strictObject({ id: z.string().min(1), level: z.string(), name: z.string().optional() }),
  ),
})
const settingValueSchema = z.union([z.string(), z.number(), z.boolean(), settingPicksSchema])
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

export interface PendingCallRecord {
  readonly token: string
  readonly target: TargetRef
  readonly entryId: string
  readonly toolName: string
  readonly args: ConnectorJson
  readonly account?: string
  readonly preview: ConnectorPreview
  readonly snapshot?: ConnectorJson
  readonly sessionId?: string
  readonly sessionClass?: string
  readonly waitMs: number
  readonly ttlMs: number
  readonly createdAt: number
  readonly approvedAt?: number
  readonly usedAt?: number
}

const previewSchema: z.ZodType<ConnectorPreview> = z.strictObject({
  title: z.string().min(1),
  fields: z.array(z.strictObject({ label: z.string(), value: z.string() })),
  body: z.string().optional(),
})

export const pendingCallRecordSchema: z.ZodType<PendingCallRecord> = z.strictObject({
  token: z.string().min(1),
  target: targetRefSchema,
  entryId: z.string().min(1),
  toolName: z.string().min(1),
  args: z.json(),
  account: z.string().min(1).optional(),
  preview: previewSchema,
  snapshot: z.json().optional(),
  sessionId: z.string().min(1).optional(),
  sessionClass: z.string().min(1).optional(),
  waitMs: z.number().int().nonnegative(),
  ttlMs: z.number().int().positive(),
  createdAt: z.number().int().nonnegative(),
  approvedAt: z.number().int().nonnegative().optional(),
  usedAt: z.number().int().nonnegative().optional(),
})

export interface ConsentRecord {
  readonly entryId: string
  readonly digest: string
  readonly grantedAt: number
}

export const consentRecordSchema: z.ZodType<ConsentRecord> = z.strictObject({
  entryId: z.string().min(1),
  digest: z.string().min(1),
  grantedAt: z.number().int().nonnegative(),
})

export const CONNECTORS_DOMAIN = {
  name: "dsh_connectors",
  version: 4,
  compatibleVersions: [1, 2, 3],
  tables: {
    entries: { valueSchema: entryRecordSchema },
    entry_states: { valueSchema: entryStateRecordSchema },
    overrides: { valueSchema: entryOverrideRecordSchema },
    pending_calls: { valueSchema: pendingCallRecordSchema },
    consents: { valueSchema: consentRecordSchema },
  },
} as const
