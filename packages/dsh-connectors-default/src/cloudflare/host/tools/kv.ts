import { bounded, json, oneLine, sizeLabel } from "../../../mail/library"
import { accessOf } from "../access"
import type { CloudflareClient } from "../cloudflare/client"
import {
  accountIdOf,
  cursorOf,
  kvKeyOf,
  limitOf,
  namespaceIdOf,
  pageOf,
  perPageOf,
  textOf,
} from "../model/ids"
import {
  type KvKeyFacts,
  KvKeySnapshotSchema,
  kvKeyData,
  kvKeyFactsKey,
  kvKeyFactsOf,
  kvKeyFactsText,
  kvKeyLine,
  kvNamespaceData,
  kvNamespaceLine,
  kvValueLabel,
} from "../model/kv"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  cursorData,
  cursorNote,
  DETAIL_RESULT_CHARS,
  fittedBody,
  LIST_RESULT_CHARS,
  pageData,
  pageNote,
  untrustedText,
} from "../model/text"
import {
  ASK_PERMISSION,
  pageParameter,
  perPageParameter,
  READ_PERMISSION,
  tool,
  UNTRUSTED,
} from "./kit"

const KV_VALUE_LIMIT = 25 * 1024 * 1024
const VALUE_PREVIEW_BYTES = 8 * 1024
const VALUE_PREVIEW_CHARS = 2000

function integerOf(value: number | undefined, min: number, name: string): number | undefined {
  if (value === undefined) return undefined
  if (!Number.isSafeInteger(value) || value < min)
    throw new Error(`${name} must be an integer of at least ${min}`)
  return value
}

async function existingKeyOf(
  client: CloudflareClient,
  accountId: string,
  namespaceId: string,
  key: string,
  signal: AbortSignal,
): Promise<KvKeyFacts | null> {
  const keys = await client.kvKeys(accountId, namespaceId, { limit: 10, prefix: key }, signal)
  const found = keys.items.find((item) => item.name === key)
  if (found === undefined) return null
  const value = await client.kvValue(accountId, namespaceId, key, VALUE_PREVIEW_BYTES, signal)
  return kvKeyFactsOf(found, new TextDecoder().decode(value.data), value.truncated)
}

function snapshotJson(namespaceId: string, key: string, existing: KvKeyFacts | null) {
  return json({ namespaceId, key, existing })
}

function valuePreviewOf(value: string): string {
  if (value.length <= VALUE_PREVIEW_CHARS) return value
  return `${value.slice(0, VALUE_PREVIEW_CHARS)}\n... (${value.length - VALUE_PREVIEW_CHARS} more characters)`
}

function kvInputOf(args: {
  readonly account_id: string
  readonly namespace_id: string
  readonly key: string
}) {
  return {
    accountId: accountIdOf(args.account_id),
    namespaceId: namespaceIdOf(args.namespace_id),
    key: kvKeyOf(args.key),
  }
}

export function kvTools(options: {
  readonly maxUploadBytes: number
  readonly maxDownloadBytes: number
}) {
  return [
    tool({
      name: "list_kv_namespaces",
      description: `List the Workers KV namespaces in an account. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        page: pageParameter,
        per_page: perPageParameter(1000, 20),
        order: {
          type: "string",
          enum: ["id", "title"],
          description: "A field to sort namespaces by.",
        },
        direction: { type: "string", enum: ["asc", "desc"], description: "Sort direction." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Workers KV namespaces?",
        fields: [{ label: "Account", value: args.account_id }],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.kvNamespaces(
          accountIdOf(args.account_id),
          {
            page: pageOf(args.page),
            perPage: perPageOf(args.per_page, 1, 1000, 20),
            ...(args.order === undefined ? {} : { order: args.order }),
            ...(args.direction === undefined ? {} : { direction: args.direction }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "Workers KV namespaces",
            result.items.map(kvNamespaceLine),
            "No Workers KV namespaces.",
            pageNote(result.info, result.items.length),
          ),
          data: { namespaces: result.items.map(kvNamespaceData), ...pageData(result.info) },
        }
      },
    }),
    tool({
      name: "list_kv_keys",
      description: `List key names in a Workers KV namespace. Keys include expiration and metadata; values are not returned. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        namespace_id: {
          type: "string",
          required: true,
          description: "The Workers KV namespace id.",
        },
        prefix: { type: "string", description: "Only keys that start with this text." },
        cursor: { type: "string", description: "The cursor from a previous page." },
        limit: { type: "integer", description: "10 to 1000; default 100." },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List Workers KV keys?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Namespace", value: args.namespace_id },
        ],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.kvKeys(
          accountIdOf(args.account_id),
          namespaceIdOf(args.namespace_id),
          {
            limit: limitOf(args.limit, 10, 1000, 100),
            ...(args.prefix === undefined ? {} : { prefix: textOf(args.prefix, "prefix", 512) }),
            ...(args.cursor === undefined ? {} : { cursor: cursorOf(args.cursor) }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "Workers KV keys",
            result.items.map(kvKeyLine),
            "No Workers KV keys.",
            cursorNote(result.info),
          ),
          data: { keys: result.items.map(kvKeyData), ...cursorData(result.info) },
        }
      },
    }),
    tool({
      name: "get_kv_value",
      description: `Read a Workers KV value as UTF-8 text. Long values are returned in parts with offset. Binary values are not read in this version. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        namespace_id: {
          type: "string",
          required: true,
          description: "The Workers KV namespace id.",
        },
        key: { type: "string", required: true, description: "The key name." },
        offset: {
          type: "integer",
          description: "Start at this character of the value; default 0.",
        },
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Read this Workers KV value?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Namespace", value: args.namespace_id },
          { label: "Key", value: args.key },
        ],
      }),
      async execute(args, run) {
        const input = kvInputOf(args)
        const value = await accessOf(run).client.kvValue(
          input.accountId,
          input.namespaceId,
          input.key,
          options.maxDownloadBytes,
          run.signal,
        )
        if (value.truncated) {
          throw new Error(
            `the value of ${oneLine(input.key)} is larger than ${options.maxDownloadBytes} bytes; raise downloads.maxBytes (at most 32 MiB)`,
          )
        }
        let text: string
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(value.data)
        } catch {
          throw new Error(
            "this Workers KV value is not UTF-8 text; binary values are not read in this version",
          )
        }
        const offset = bounded(args.offset, 0, Number.MAX_SAFE_INTEGER, 0, "offset")
        const expiration = value.headers.expiration
        const fitted = fittedBody(
          kvValueLabel(input.key, expiration),
          text,
          offset,
          DETAIL_RESULT_CHARS,
          (next) => `call cloudflare_get_kv_value again with offset ${next}`,
        )
        return {
          text: fitted.text,
          data: {
            namespaceId: input.namespaceId,
            key: input.key,
            offset,
            shown: fitted.shown,
            total: text.length,
            bytes: value.data.byteLength,
            ...(expiration === undefined ? {} : { expiration }),
          },
        }
      },
    }),
    tool({
      name: "put_kv_value",
      description: `Write a text value under a Workers KV key. The key must have no metadata, because writing a value would remove existing metadata and this version cannot write metadata. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        namespace_id: {
          type: "string",
          required: true,
          description: "The Workers KV namespace id.",
        },
        key: { type: "string", required: true, description: "The key name." },
        value: { type: "string", required: true, description: "The text to store." },
        expiration: {
          type: "integer",
          description: "Expire at this time, in seconds since the UNIX epoch.",
        },
        expiration_ttl: {
          type: "integer",
          description: "Expire after this many seconds; at least 60.",
        },
      },
      permission: ASK_PERMISSION,
      exclusive: "kv-write",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const input = kvInputOf(args)
        if (args.expiration !== undefined) integerOf(args.expiration, 0, "expiration")
        if (args.expiration_ttl !== undefined) integerOf(args.expiration_ttl, 60, "expiration_ttl")
        if (
          new TextEncoder().encode(args.value).byteLength >
          Math.min(options.maxUploadBytes, KV_VALUE_LIMIT)
        ) {
          throw new Error("the value is larger than the upload limit")
        }
        const existing = await existingKeyOf(
          accessOf(run).client,
          input.accountId,
          input.namespaceId,
          input.key,
          run.signal,
        )
        if (existing !== null && existing.metadata !== null) {
          throw new Error(
            "this key has metadata; writing a value would remove it, and this version cannot write metadata",
          )
        }
        return snapshotJson(input.namespaceId, input.key, existing)
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(KvKeySnapshotSchema, snapshot)
        const bytes = new TextEncoder().encode(args.value)
        const fields = [
          { label: "Namespace", value: shown.namespaceId },
          { label: "Key", value: oneLine(shown.key) },
          { label: "Current", value: kvKeyFactsText(shown.existing) },
          {
            label: "New value",
            value: `${sizeLabel(bytes.byteLength)} (${bytes.byteLength} bytes)`,
          },
          {
            label: "Expiration",
            value:
              args.expiration_ttl !== undefined
                ? `in ${args.expiration_ttl} seconds`
                : args.expiration !== undefined
                  ? `at ${args.expiration} seconds since the epoch`
                  : "none",
          },
        ]
        return {
          title: "Write this Workers KV value?",
          fields,
          body: valuePreviewOf(args.value),
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(KvKeySnapshotSchema, run)
        const input = kvInputOf(args)
        const existing = await existingKeyOf(
          accessOf(run).client,
          input.accountId,
          input.namespaceId,
          input.key,
          run.signal,
        )
        return kvKeyFactsKey(shown.existing) === kvKeyFactsKey(existing)
          ? { proceed: true }
          : {
              proceed: false,
              reason: "the Workers KV key changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const input = kvInputOf(args)
        if (args.expiration !== undefined) integerOf(args.expiration, 0, "expiration")
        if (args.expiration_ttl !== undefined) integerOf(args.expiration_ttl, 60, "expiration_ttl")
        const bytes = new TextEncoder().encode(args.value)
        const limit = Math.min(options.maxUploadBytes, KV_VALUE_LIMIT)
        if (bytes.byteLength > limit) {
          throw new Error(
            `the value is ${bytes.byteLength} bytes, larger than the upload limit of ${limit} bytes`,
          )
        }
        const expiration = args.expiration
        const expirationTtl = args.expiration_ttl
        await accessOf(run).client.putKvValue(
          input.accountId,
          input.namespaceId,
          input.key,
          bytes,
          {
            ...(expiration === undefined ? {} : { expiration }),
            ...(expirationTtl === undefined ? {} : { expirationTtl }),
          },
          run.signal,
        )
        return {
          text: `Wrote ${sizeLabel(bytes.byteLength)} to ${oneLine(input.key)}.`,
          data: {
            namespaceId: input.namespaceId,
            key: input.key,
            bytes: bytes.byteLength,
            ...(expiration === undefined ? {} : { expiration }),
            ...(expirationTtl === undefined ? {} : { expirationTtl }),
          },
        }
      },
    }),
    tool({
      name: "delete_kv_value",
      description: `Delete a Workers KV key and its value. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        namespace_id: {
          type: "string",
          required: true,
          description: "The Workers KV namespace id.",
        },
        key: { type: "string", required: true, description: "The key name." },
      },
      permission: ASK_PERMISSION,
      exclusive: "kv-write",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const input = kvInputOf(args)
        const existing = await existingKeyOf(
          accessOf(run).client,
          input.accountId,
          input.namespaceId,
          input.key,
          run.signal,
        )
        if (existing === null) throw new Error("there is no Workers KV key with this name")
        return snapshotJson(input.namespaceId, input.key, existing)
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(KvKeySnapshotSchema, snapshot)
        return {
          title: "Delete this Workers KV key?",
          fields: [
            { label: "Namespace", value: shown.namespaceId },
            { label: "Key", value: oneLine(shown.key) },
            { label: "Current", value: kvKeyFactsText(shown.existing) },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(KvKeySnapshotSchema, run)
        const input = kvInputOf(args)
        const existing = await existingKeyOf(
          accessOf(run).client,
          input.accountId,
          input.namespaceId,
          input.key,
          run.signal,
        )
        return kvKeyFactsKey(shown.existing) === kvKeyFactsKey(existing)
          ? { proceed: true }
          : {
              proceed: false,
              reason: "the Workers KV key changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const shown = shownSnapshot(KvKeySnapshotSchema, run)
        const input = kvInputOf(args)
        await accessOf(run).client.deleteKvValue(
          input.accountId,
          input.namespaceId,
          input.key,
          run.signal,
        )
        return {
          text: `Deleted ${oneLine(input.key)}.`,
          data: json({
            namespaceId: shown.namespaceId,
            key: shown.key,
            ...(shown.existing === null ? {} : shown.existing),
          }),
        }
      },
    }),
  ] as const
}
