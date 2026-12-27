import {
  json,
  mimeTypeOf,
  oneLine,
  sizeLabel,
  workspacePath,
  writeFileOf,
} from "../../../mail/library"
import { accessOf } from "../access"
import type { CloudflareClient, CloudflareRawAnswer } from "../cloudflare/client"
import {
  accountIdOf,
  bucketNameOf,
  cursorOf,
  jurisdictionOf,
  perPageOf,
  r2KeyOf,
  textOf as requiredText,
} from "../model/ids"
import {
  type R2ObjectFacts,
  R2ObjectSnapshotSchema,
  r2BucketData,
  r2BucketLine,
  r2ObjectData,
  r2ObjectFacts,
  r2ObjectFactsKey,
  r2ObjectFactsText,
  r2ObjectLine,
} from "../model/r2"
import { shownSnapshot, snapshotOf } from "../model/snapshot"
import {
  cursorData,
  cursorNote,
  DETAIL_RESULT_CHARS,
  LIST_RESULT_CHARS,
  untrustedText,
} from "../model/text"
import { ASK_PERMISSION, perPageParameter, READ_PERMISSION, tool, UNTRUSTED } from "./kit"

function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1)
}

function contentHeaders(answer: CloudflareRawAnswer) {
  return {
    contentType: oneLine(answer.headers["content-type"] ?? "application/octet-stream"),
    etag: answer.headers.etag,
    lastModified: answer.headers["last-modified"],
  }
}

async function existingObjectOf(
  client: CloudflareClient,
  accountId: string,
  bucket: string,
  key: string,
  jurisdiction: string | undefined,
  signal: AbortSignal,
): Promise<R2ObjectFacts | null> {
  const result = await client.r2Objects(
    accountId,
    bucket,
    { perPage: 1, prefix: key, ...(jurisdiction === undefined ? {} : { jurisdiction }) },
    signal,
  )
  const object = result.items.find((item) => item.key === key)
  return object === undefined ? null : r2ObjectFacts(object)
}

function objectSnapshotJson(bucket: string, key: string, existing: R2ObjectFacts | null) {
  return json({ bucket, key, existing })
}

export function r2Tools(options: {
  readonly maxUploadBytes: number
  readonly maxDownloadBytes: number
}) {
  return [
    tool({
      name: "list_r2_buckets",
      description: `List the R2 buckets in an account. Use jurisdiction for buckets outside the default jurisdiction. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        jurisdiction: {
          type: "string",
          enum: ["default", "eu", "us", "fedramp", "fedramp-high"],
          description: "The bucket jurisdiction; default is default.",
        },
        name_contains: {
          type: "string",
          description: "Only buckets whose name contains this text.",
        },
        start_after: { type: "string", description: "Start after this bucket name." },
        cursor: { type: "string", description: "The cursor from a previous page." },
        per_page: perPageParameter(1000, 20),
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List R2 buckets?",
        fields: [
          { label: "Account", value: args.account_id },
          ...(args.jurisdiction === undefined
            ? []
            : [{ label: "Jurisdiction", value: args.jurisdiction }]),
        ],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.r2Buckets(
          accountIdOf(args.account_id),
          {
            perPage: perPageOf(args.per_page, 1, 1000, 20),
            ...(args.cursor === undefined ? {} : { cursor: cursorOf(args.cursor) }),
            ...(args.name_contains === undefined
              ? {}
              : { nameContains: requiredText(args.name_contains, "name_contains", 64) }),
            ...(args.start_after === undefined
              ? {}
              : { startAfter: requiredText(args.start_after, "start_after", 64) }),
            ...(args.jurisdiction === undefined
              ? {}
              : { jurisdiction: jurisdictionOf(args.jurisdiction) }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "R2 buckets",
            result.items.map(r2BucketLine),
            "No R2 buckets.",
            cursorNote(result.info),
          ),
          data: { buckets: result.items.map(r2BucketData), ...cursorData(result.info) },
        }
      },
    }),
    tool({
      name: "list_r2_objects",
      description: `List the objects in an R2 bucket. Use prefix to limit the keys. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        bucket: { type: "string", required: true, description: "The R2 bucket name." },
        jurisdiction: {
          type: "string",
          enum: ["default", "eu", "us", "fedramp", "fedramp-high"],
          description: "The bucket jurisdiction; default is default.",
        },
        prefix: { type: "string", description: "Only objects whose key starts with this text." },
        delimiter: { type: "string", description: "A single character to group keys by." },
        start_after: { type: "string", description: "Start after this object key." },
        cursor: { type: "string", description: "The cursor from a previous page." },
        per_page: perPageParameter(1000, 20),
      },
      permission: READ_PERMISSION,
      readOnly: true,
      maxResultChars: LIST_RESULT_CHARS,
      preview: (args) => ({
        title: "List R2 objects?",
        fields: [
          { label: "Account", value: args.account_id },
          { label: "Bucket", value: args.bucket },
          ...(args.prefix === undefined ? [] : [{ label: "Prefix", value: args.prefix }]),
        ],
      }),
      async execute(args, run) {
        const result = await accessOf(run).client.r2Objects(
          accountIdOf(args.account_id),
          bucketNameOf(args.bucket),
          {
            perPage: perPageOf(args.per_page, 1, 1000, 20),
            ...(args.cursor === undefined ? {} : { cursor: cursorOf(args.cursor) }),
            ...(args.prefix === undefined
              ? {}
              : { prefix: requiredText(args.prefix, "prefix", 1024) }),
            ...(args.delimiter === undefined ? {} : { delimiter: delimiterOf(args.delimiter) }),
            ...(args.start_after === undefined
              ? {}
              : { startAfter: requiredText(args.start_after, "start_after", 1024) }),
            ...(args.jurisdiction === undefined
              ? {}
              : { jurisdiction: jurisdictionOf(args.jurisdiction) }),
          },
          run.signal,
        )
        return {
          text: untrustedText(
            "R2 objects",
            result.items.map(r2ObjectLine),
            "No R2 objects.",
            cursorNote(result.info),
          ),
          data: { objects: result.items.map(r2ObjectData), ...cursorData(result.info) },
        }
      },
    }),
    tool({
      name: "get_r2_object",
      description: `Save an R2 object into a file where this tool runs. The file is not saved when the object is larger than ${options.maxDownloadBytes} bytes. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        bucket: { type: "string", required: true, description: "The R2 bucket name." },
        key: { type: "string", required: true, description: "The object key." },
        path: {
          type: "string",
          required: true,
          description: "Where to save it; relative paths start at the workspace.",
        },
        jurisdiction: {
          type: "string",
          enum: ["default", "eu", "us", "fedramp", "fedramp-high"],
          description: "The bucket jurisdiction; default is default.",
        },
      },
      permission: READ_PERMISSION,
      requires: ["files.write"],
      maxResultChars: DETAIL_RESULT_CHARS,
      preview: (args) => ({
        title: "Save this R2 object?",
        fields: [
          { label: "Bucket", value: args.bucket },
          { label: "Key", value: args.key },
          { label: "Path", value: args.path },
        ],
      }),
      async execute(args, run) {
        const files = run.capability("files.write")
        const path = workspacePath(files, requiredText(args.path, "path", 4096))
        if (fileNameOf(path) === "") throw new Error(`${args.path} is not a file`)
        const answer = await accessOf(run).client.r2Object(
          accountIdOf(args.account_id),
          bucketNameOf(args.bucket),
          r2KeyOf(args.key),
          options.maxDownloadBytes,
          args.jurisdiction === undefined ? undefined : jurisdictionOf(args.jurisdiction),
          run.signal,
        )
        if (answer.truncated) {
          throw new Error(
            `${oneLine(args.key)} is larger than ${options.maxDownloadBytes} bytes; it was not saved.`,
          )
        }
        await writeFileOf(files, path, answer.data)
        const headers = contentHeaders(answer)
        return {
          text: `Saved ${sizeLabel(answer.data.byteLength)} (${headers.contentType}) to ${path}.`,
          data: {
            bucket: args.bucket,
            key: args.key,
            path,
            bytes: answer.data.byteLength,
            contentType: headers.contentType,
            ...(headers.etag === undefined ? {} : { etag: headers.etag }),
            ...(headers.lastModified === undefined ? {} : { lastModified: headers.lastModified }),
          },
        }
      },
    }),
    tool({
      name: "put_r2_object",
      description: `Upload a file as an R2 object. The file is not sent when it is larger than ${options.maxUploadBytes} bytes. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        bucket: { type: "string", required: true, description: "The R2 bucket name." },
        key: { type: "string", required: true, description: "The object key." },
        path: {
          type: "string",
          required: true,
          description: "The file to upload; relative paths start at the workspace.",
        },
        jurisdiction: {
          type: "string",
          enum: ["default", "eu", "us", "fedramp", "fedramp-high"],
          description: "The bucket jurisdiction; default is default.",
        },
        content_type: {
          type: "string",
          description: "The media type; inferred from the file name when omitted.",
        },
      },
      permission: ASK_PERMISSION,
      requires: ["files.read"],
      exclusive: "r2-write",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const accountId = accountIdOf(args.account_id)
        const bucket = bucketNameOf(args.bucket)
        const key = r2KeyOf(args.key)
        requiredText(args.path, "path", 4096)
        const existing = await existingObjectOf(
          accessOf(run).client,
          accountId,
          bucket,
          key,
          args.jurisdiction === undefined ? undefined : jurisdictionOf(args.jurisdiction),
          run.signal,
        )
        return objectSnapshotJson(bucket, key, existing)
      },
      preview: (args, snapshot) => {
        const shown = snapshotOf(R2ObjectSnapshotSchema, snapshot)
        const name = fileNameOf(args.path)
        const contentType =
          args.content_type === undefined
            ? mimeTypeOf(name)
            : requiredText(args.content_type, "content_type", 255)
        return {
          title: "Upload this R2 object?",
          fields: [
            { label: "Bucket", value: shown.bucket },
            { label: "Key", value: oneLine(shown.key) },
            { label: "Source", value: args.path },
            { label: "Content type", value: contentType },
            {
              label: "Existing object",
              value: shown.existing === null ? "none" : r2ObjectFactsText(shown.existing),
            },
            {
              label: "Action",
              value:
                shown.existing === null ? "create a new object" : "replace the existing object",
            },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(R2ObjectSnapshotSchema, run)
        const existing = await existingObjectOf(
          accessOf(run).client,
          accountIdOf(args.account_id),
          bucketNameOf(args.bucket),
          r2KeyOf(args.key),
          args.jurisdiction === undefined ? undefined : jurisdictionOf(args.jurisdiction),
          run.signal,
        )
        return r2ObjectFactsKey(shown.existing) === r2ObjectFactsKey(existing)
          ? { proceed: true }
          : {
              proceed: false,
              reason: "the R2 object changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const files = run.capability("files.read")
        const path = workspacePath(files, requiredText(args.path, "path", 4096))
        const name = fileNameOf(path)
        if (name === "") throw new Error(`${args.path} is not a file`)
        const data = await files.readFile(path, {
          maxBytes: options.maxUploadBytes,
          signal: run.signal,
        })
        const contentType =
          args.content_type === undefined
            ? mimeTypeOf(name)
            : requiredText(args.content_type, "content_type", 255)
        const result = await accessOf(run).client.putR2Object(
          accountIdOf(args.account_id),
          bucketNameOf(args.bucket),
          r2KeyOf(args.key),
          data,
          contentType,
          args.jurisdiction === undefined ? undefined : jurisdictionOf(args.jurisdiction),
          run.signal,
        )
        return {
          text: `Uploaded ${sizeLabel(data.byteLength)} (${oneLine(contentType)}) to ${oneLine(args.key)}.`,
          data: {
            bucket: args.bucket,
            key: args.key,
            path,
            bytes: data.byteLength,
            contentType,
            ...(result.etag === undefined ? {} : { etag: result.etag }),
            ...(result.uploaded === undefined ? {} : { uploaded: result.uploaded }),
            ...(result.version === undefined ? {} : { version: result.version }),
          },
        }
      },
    }),
    tool({
      name: "delete_r2_object",
      description: `Delete an R2 object. The owner is asked first. ${UNTRUSTED}`,
      parameters: {
        account_id: { type: "string", required: true, description: "The Cloudflare account id." },
        bucket: { type: "string", required: true, description: "The R2 bucket name." },
        key: { type: "string", required: true, description: "The object key." },
        jurisdiction: {
          type: "string",
          enum: ["default", "eu", "us", "fedramp", "fedramp-high"],
          description: "The bucket jurisdiction; default is default.",
        },
      },
      permission: ASK_PERMISSION,
      exclusive: "r2-write",
      maxResultChars: DETAIL_RESULT_CHARS,
      async snapshot(args, run) {
        const accountId = accountIdOf(args.account_id)
        const bucket = bucketNameOf(args.bucket)
        const key = r2KeyOf(args.key)
        const existing = await existingObjectOf(
          accessOf(run).client,
          accountId,
          bucket,
          key,
          args.jurisdiction === undefined ? undefined : jurisdictionOf(args.jurisdiction),
          run.signal,
        )
        if (existing === null) throw new Error("there is no R2 object with this key")
        return objectSnapshotJson(bucket, key, existing)
      },
      preview: (_args, snapshot) => {
        const shown = snapshotOf(R2ObjectSnapshotSchema, snapshot)
        return {
          title: "Delete this R2 object?",
          fields: [
            { label: "Bucket", value: shown.bucket },
            { label: "Key", value: oneLine(shown.key) },
            {
              label: "Object",
              value: shown.existing === null ? "none" : r2ObjectFactsText(shown.existing),
            },
          ],
        }
      },
      async recheck(args, run) {
        const shown = shownSnapshot(R2ObjectSnapshotSchema, run)
        const existing = await existingObjectOf(
          accessOf(run).client,
          accountIdOf(args.account_id),
          bucketNameOf(args.bucket),
          r2KeyOf(args.key),
          args.jurisdiction === undefined ? undefined : jurisdictionOf(args.jurisdiction),
          run.signal,
        )
        return r2ObjectFactsKey(shown.existing) === r2ObjectFactsKey(existing)
          ? { proceed: true }
          : {
              proceed: false,
              reason: "the R2 object changed since it was shown for approval; read it again",
            }
      },
      async execute(args, run) {
        const shown = shownSnapshot(R2ObjectSnapshotSchema, run)
        await accessOf(run).client.deleteR2Object(
          accountIdOf(args.account_id),
          bucketNameOf(args.bucket),
          r2KeyOf(args.key),
          args.jurisdiction === undefined ? undefined : jurisdictionOf(args.jurisdiction),
          run.signal,
        )
        return {
          text: `Deleted ${oneLine(shown.key)}.`,
          data: {
            bucket: shown.bucket,
            key: shown.key,
            ...(shown.existing === null ? {} : shown.existing),
          },
        }
      },
    }),
  ] as const
}

function delimiterOf(value: string): string {
  if ([...value].length !== 1) throw new Error("delimiter must be one character")
  return value
}
