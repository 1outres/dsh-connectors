import { z } from "zod"
import {
  CONNECTOR_ID,
  type ConnectorJson,
  MAX_CONNECTION_LABEL,
  MAX_SIGN_IN_FIELD_LENGTH,
  PERMISSIONS,
  SETTING_PICK_MODES,
} from "../../contract"
import { isConnectorJson } from "../../shared/json"
import { MAX_PICK_ID_LENGTH, MAX_SETTING_PICKS } from "../../shared/settings"

const MAX_ID = 256
const MAX_TEXT = 8192
const MAX_LIST = 64

const id = z.string().min(1).max(MAX_ID)
const kindId = z.string().regex(CONNECTOR_ID)
const text = z.string().max(MAX_TEXT)

export const json = z.custom<ConnectorJson>((value) => isConnectorJson(value), {
  message: "the value is not JSON",
})

export const targetRef = z.strictObject({ kind: kindId, id })

export const pageSubject = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("global"), targetKind: kindId }),
  z.strictObject({ kind: z.literal("target"), target: targetRef }),
])

const scope = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("global") }),
  z.strictObject({ kind: z.literal("target"), target: targetRef }),
])

const permission = z.enum(PERMISSIONS)
const pick = z.strictObject({
  id: z.string().min(1).max(MAX_PICK_ID_LENGTH),
  level: id,
  name: text.optional(),
})
const picks = z.strictObject({
  mode: z.enum(SETTING_PICK_MODES),
  level: id,
  picks: z.array(pick).max(MAX_SETTING_PICKS),
})
const settingValue = z.union([text, z.number(), z.boolean(), picks])

export const entryEdit = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("switch"), on: z.boolean() }),
  z.strictObject({ kind: z.literal("switch-reset") }),
  z.strictObject({ kind: z.literal("accounts"), accounts: z.array(id).max(MAX_LIST) }),
  z.strictObject({ kind: z.literal("accounts-reset") }),
  z.strictObject({ kind: z.literal("setting"), key: id, value: settingValue }),
  z.strictObject({ kind: z.literal("setting-reset"), key: id }),
  z.strictObject({
    kind: z.literal("permission"),
    tool: id,
    account: id.optional(),
    permission,
  }),
  z.strictObject({ kind: z.literal("permission-reset"), tool: id, account: id.optional() }),
])

export const newEntry = z.strictObject({
  source: z.strictObject({ id: kindId, input: json }),
  scope,
  accounts: z.array(id).max(MAX_LIST),
  settings: z.record(id, settingValue),
  permissions: z.record(id, permission),
  initially: z.record(kindId, z.boolean()).optional(),
})

export const entryId = id
export const settingKey = id
export const digest = id

const services = z.array(id).min(1).max(MAX_LIST)
const label = z.string().max(MAX_CONNECTION_LABEL * 4)
const values = z.record(z.string().max(MAX_ID), z.string().max(MAX_TEXT))

export const authorizeRequest = z.strictObject({
  provider: id,
  services: services,
  label: label.optional(),
  connectionId: id.optional(),
  origin: z.string().min(1).max(2048),
})

export const beginRequest = z.union([
  z.strictObject({ provider: id, services, label: label.optional() }),
  z.strictObject({ provider: id, connectionId: id, label: label.optional() }),
])

export const stepAnswer = z.strictObject({
  values: z.record(z.string().max(MAX_ID), z.string().max(MAX_SIGN_IN_FIELD_LENGTH)),
})

export const credentialRequest = z.union([
  z.strictObject({
    provider: id,
    services,
    server: z.string().max(2048).optional(),
    values,
    plainHttp: z.literal(true).optional(),
    label: label.optional(),
  }),
  z.strictObject({
    provider: id,
    connectionId: id,
    values,
    plainHttp: z.literal(true).optional(),
    label: label.optional(),
  }),
])

export const clientChange = z.strictObject({
  clientId: z.string().max(2048),
  clientSecret: z.discriminatedUnion("op", [
    z.strictObject({ op: z.literal("keep") }),
    z.strictObject({ op: z.literal("set"), value: z.string().max(2048) }),
    z.strictObject({ op: z.literal("clear") }),
  ]),
})

export const connectionLabel = label

export const mcpLoadRequest = z.strictObject({
  connectionId: id.optional(),
  target: targetRef.optional(),
})

export const mcpToolPermissions = z.record(z.string().min(1).max(MAX_ID), permission)

export const inquiryId = id

export const inquiryChoice = id

export function parsed<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  throw new Error(`${what} is not valid: ${z.prettifyError(result.error)}`)
}
