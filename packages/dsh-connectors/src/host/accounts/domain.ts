import { z } from "zod"
import {
  CONNECTION_STATUSES,
  CREDENTIAL_FIELD_KEY,
  MAX_CREDENTIAL_FIELD_LENGTH,
  MAX_CREDENTIAL_SERVER_LENGTH,
} from "../../contract/connections"
import type { ConnectorJson, ConnectorText } from "../../contract/json"
import { isNormalServer } from "../../shared/accounts-fields"

const time = z.number().int().nonnegative()

const statusReasonSchema = z.strictObject({ en: z.string(), ja: z.string().optional() })

const scopesSchema = z.array(z.string().min(1))

export const MAX_REFERENCE_LENGTH = 2048

export const referenceSchema = z
  .json()
  .refine((value) => JSON.stringify(value).length <= MAX_REFERENCE_LENGTH, {
    message: `a reference is at most ${MAX_REFERENCE_LENGTH} characters of JSON`,
  })

const authoritySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("oauth"),
    issuer: z.string().min(1),
    grantedScopes: scopesSchema,
  }),
  z.strictObject({ kind: z.literal("managed"), reference: referenceSchema }),
  z.strictObject({
    kind: z.literal("credential"),
    server: z
      .string()
      .min(1)
      .max(MAX_CREDENTIAL_SERVER_LENGTH)
      .refine(isNormalServer, { message: "the server is not an http(s) URL in its normal form" }),
    parameters: z.record(
      z.string().regex(CREDENTIAL_FIELD_KEY),
      z.string().max(MAX_CREDENTIAL_FIELD_LENGTH),
    ),
  }),
  z.strictObject({ kind: z.literal("secret") }),
])

export type ConnectionAuthority =
  | { readonly kind: "oauth"; readonly issuer: string; readonly grantedScopes: readonly string[] }
  | { readonly kind: "managed"; readonly reference: ConnectorJson }
  | {
      readonly kind: "credential"
      readonly server: string
      readonly parameters: Readonly<Record<string, string>>
    }
  | { readonly kind: "secret" }

export interface ConnectionRecord {
  readonly id: string
  readonly provider: string
  readonly services: readonly string[]
  readonly label: string
  readonly account: {
    readonly subject: string
    readonly email?: string
    readonly name?: string
  }
  readonly authority: ConnectionAuthority
  readonly status: (typeof CONNECTION_STATUSES)[number]
  readonly statusReason?: ConnectorText
  readonly createdAt: number
  readonly authorizedAt: number
}

export const connectionRecordSchema: z.ZodType<ConnectionRecord> = z.strictObject({
  id: z.string().min(1),
  provider: z.string().min(1),
  services: z.array(z.string().min(1)),
  label: z.string().min(1),
  account: z.strictObject({
    subject: z.string().min(1),
    email: z.string().optional(),
    name: z.string().optional(),
  }),
  authority: authoritySchema,
  status: z.enum(CONNECTION_STATUSES),
  statusReason: statusReasonSchema.optional(),
  createdAt: time,
  authorizedAt: time,
})

export interface ClientRecord {
  readonly provider: string
  readonly clientId: string
  readonly authMethod?: "none" | "client_secret_post" | "client_secret_basic"
  readonly updatedAt: number
}

export const clientRecordSchema: z.ZodType<ClientRecord> = z.strictObject({
  provider: z.string().min(1),
  clientId: z.string().min(1),
  authMethod: z.enum(["none", "client_secret_post", "client_secret_basic"]).optional(),
  updatedAt: time,
})

export interface RemovalRecord {
  readonly connectionId: string
  readonly provider: string
  readonly subject: string
  readonly reference: ConnectorJson
  readonly label: string
  readonly email?: string
  readonly since: number
  readonly problem?: string
}

export const removalRecordSchema: z.ZodType<RemovalRecord> = z.strictObject({
  connectionId: z.string().min(1),
  provider: z.string().min(1),
  subject: z.string().min(1),
  reference: referenceSchema,
  label: z.string().min(1),
  email: z.string().optional(),
  since: time,
  problem: z.string().optional(),
})

export const CONNECTOR_ACCOUNTS_DOMAIN = {
  name: "dsh_connector_accounts",
  version: 1,
  tables: {
    connections: { valueSchema: connectionRecordSchema },
    clients: { valueSchema: clientRecordSchema },
    removals: { valueSchema: removalRecordSchema },
  },
} as const
