import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import type { z } from "zod"
import { json as asJson } from "../../../mail/library"
import type { MatrixEvent } from "../model/event"
import {
  AccountDataSchema,
  CreateRoomSchema,
  EventSchema,
  JoinedMembersSchema,
  MessagesSchema,
  ProfileSchema,
  RelationsSchema,
  SearchSchema,
  SendEventSchema,
  SyncSchema,
  ThreadsSchema,
  UploadSchema,
  WhoamiSchema,
} from "./answers"
import { type MatrixApi, MEDIA_TIMEOUT_MS } from "./api"
import { MatrixError } from "./failure"

export interface SyncRequest {
  readonly filter: string
  readonly since?: string
}

export interface MessagesRequest {
  readonly from?: string
  readonly limit: number
  readonly filter: string
}

export interface RelationsRequest {
  readonly from?: string
  readonly limit: number
}

export interface ThreadsRequest {
  readonly include: "all" | "participated"
  readonly from?: string
  readonly limit: number
}

export interface SearchRequest {
  readonly term: string
  readonly rooms?: readonly string[]
  readonly limit: number
}

export interface CreateRoomRequest {
  readonly name?: string
  readonly topic?: string
  readonly preset: "private_chat" | "public_chat" | "trusted_private_chat"
  readonly visibility: "private" | "public"
  readonly invite?: readonly string[]
  readonly isDirect?: boolean
}

function parsed<T>(path: string, schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) {
    throw new MatrixError({
      kind: "unexpected",
      path,
      problem: result.error.issues[0]?.message ?? "it has an unexpected shape",
    })
  }
  return result.data
}

function queryOf(
  entries: Readonly<Record<string, string | readonly string[] | undefined>>,
): Record<string, string | readonly string[]> {
  const query: Record<string, string | readonly string[]> = {}
  for (const [key, value] of Object.entries(entries)) {
    if (value !== undefined) query[key] = value
  }
  return query
}

export interface MatrixClient {
  whoami(signal: AbortSignal): Promise<z.infer<typeof WhoamiSchema>>
  sync(request: SyncRequest, signal: AbortSignal): Promise<z.infer<typeof SyncSchema>>
  messages(
    roomId: string,
    request: MessagesRequest,
    signal: AbortSignal,
  ): Promise<z.infer<typeof MessagesSchema>>
  event(roomId: string, eventId: string, signal: AbortSignal): Promise<MatrixEvent>
  relations(
    roomId: string,
    eventId: string,
    relType: string | undefined,
    request: RelationsRequest,
    signal: AbortSignal,
  ): Promise<z.infer<typeof RelationsSchema>>
  threads(
    roomId: string,
    request: ThreadsRequest,
    signal: AbortSignal,
  ): Promise<z.infer<typeof ThreadsSchema>>
  search(
    request: SearchRequest,
    nextBatch: string | undefined,
    signal: AbortSignal,
  ): Promise<z.infer<typeof SearchSchema>>
  joinedMembers(roomId: string, signal: AbortSignal): Promise<z.infer<typeof JoinedMembersSchema>>
  profile(userId: string, signal: AbortSignal): Promise<z.infer<typeof ProfileSchema>>
  roomState(
    roomId: string,
    type: string,
    stateKey: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown> | undefined>
  sendEvent(
    roomId: string,
    eventType: string,
    txnId: string,
    content: ConnectorJson,
    signal: AbortSignal,
  ): Promise<z.infer<typeof SendEventSchema>>
  redact(
    roomId: string,
    eventId: string,
    txnId: string,
    reason: string | undefined,
    signal: AbortSignal,
  ): Promise<z.infer<typeof SendEventSchema>>
  upload(
    contentType: string,
    filename: string,
    data: Uint8Array,
    signal: AbortSignal,
  ): Promise<z.infer<typeof UploadSchema>>
  createRoom(
    request: CreateRoomRequest,
    signal: AbortSignal,
  ): Promise<z.infer<typeof CreateRoomSchema>>
  join(
    roomIdOrAlias: string,
    via: readonly string[] | undefined,
    signal: AbortSignal,
  ): Promise<string>
  leave(roomId: string, signal: AbortSignal): Promise<void>
  accountData(
    userId: string,
    type: string,
    signal: AbortSignal,
  ): Promise<Record<string, unknown> | undefined>
  setAccountData(
    userId: string,
    type: string,
    content: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<void>
}

export function createMatrixClient(api: MatrixApi): MatrixClient {
  const roomPath = (roomId: string, rest: string): string =>
    `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/${rest}`
  return {
    async whoami(signal) {
      const value = await api.call({
        method: "GET",
        path: "/_matrix/client/v3/account/whoami",
        signal,
      })
      return parsed("/_matrix/client/v3/account/whoami", WhoamiSchema, value)
    },
    async sync(request, signal) {
      const query = queryOf({
        filter: request.filter,
        since: request.since,
        timeout: "0",
        set_presence: "offline",
      })
      const value = await api.call({
        method: "GET",
        path: "/_matrix/client/v3/sync",
        query,
        signal,
      })
      return parsed("/_matrix/client/v3/sync", SyncSchema, value)
    },
    async messages(roomId, request, signal) {
      const path = roomPath(roomId, "messages")
      const value = await api.call({
        method: "GET",
        path,
        query: queryOf({
          dir: "b",
          from: request.from,
          limit: String(request.limit),
          filter: request.filter,
        }),
        signal,
      })
      return parsed(path, MessagesSchema, value)
    },
    async event(roomId, eventId, signal) {
      const path = roomPath(roomId, `event/${encodeURIComponent(eventId)}`)
      const value = await api.call({ method: "GET", path, signal })
      return parsed(path, EventSchema, value)
    },
    async relations(roomId, eventId, relType, request, signal) {
      const suffix = relType === undefined ? "" : `/${encodeURIComponent(relType)}`
      const path = `/_matrix/client/v1/rooms/${encodeURIComponent(roomId)}/relations/${encodeURIComponent(eventId)}${suffix}`
      const value = await api.call({
        method: "GET",
        path,
        query: queryOf({
          dir: "b",
          from: request.from,
          limit: String(request.limit),
        }),
        signal,
      })
      return parsed(path, RelationsSchema, value)
    },
    async threads(roomId, request, signal) {
      const path = `/_matrix/client/v1/rooms/${encodeURIComponent(roomId)}/threads`
      const value = await api.call({
        method: "GET",
        path,
        query: queryOf({
          include: request.include,
          from: request.from,
          limit: String(request.limit),
        }),
        signal,
      })
      return parsed(path, ThreadsSchema, value)
    },
    async search(request, nextBatch, signal) {
      const body = {
        search_categories: {
          room_events: {
            search_term: request.term,
            keys: ["content.body"],
            order_by: "recent",
            event_context: {
              before_limit: 0,
              after_limit: 0,
              include_profile: false,
              include_state: false,
            },
            filter: {
              types: ["m.room.message"],
              limit: request.limit,
              ...(request.rooms === undefined ? {} : { rooms: [...request.rooms] }),
            },
          },
        },
      }
      const path = "/_matrix/client/v3/search"
      const value = await api.call({
        method: "POST",
        path,
        query: queryOf({ next_batch: nextBatch }),
        body: { kind: "json", value: asJson(body) },
        signal,
      })
      return parsed(path, SearchSchema, value)
    },
    async joinedMembers(roomId, signal) {
      const path = roomPath(roomId, "joined_members")
      const value = await api.call({ method: "GET", path, signal })
      return parsed(path, JoinedMembersSchema, value)
    },
    async profile(userId, signal) {
      const path = `/_matrix/client/v3/profile/${encodeURIComponent(userId)}`
      const value = await api.call({ method: "GET", path, signal })
      return parsed(path, ProfileSchema, value)
    },
    async roomState(roomId, type, stateKey, signal) {
      const suffix = stateKey === "" ? "" : `/${encodeURIComponent(stateKey)}`
      const path = `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/${encodeURIComponent(type)}${suffix}`
      try {
        const value = await api.call({ method: "GET", path, signal })
        return parsed(path, AccountDataSchema, value)
      } catch (error) {
        if (error instanceof MatrixError && error.failure.kind === "not-found") return undefined
        throw error
      }
    },
    async sendEvent(roomId, eventType, txnId, content, signal) {
      const path = roomPath(
        roomId,
        `send/${encodeURIComponent(eventType)}/${encodeURIComponent(txnId)}`,
      )
      const value = await api.call({
        method: "PUT",
        path,
        body: { kind: "json", value: content },
        signal,
      })
      return parsed(path, SendEventSchema, value)
    },
    async redact(roomId, eventId, txnId, reason, signal) {
      const path = roomPath(
        roomId,
        `redact/${encodeURIComponent(eventId)}/${encodeURIComponent(txnId)}`,
      )
      const value = await api.call({
        method: "PUT",
        path,
        body: { kind: "json", value: asJson(reason === undefined ? {} : { reason }) },
        signal,
      })
      return parsed(path, SendEventSchema, value)
    },
    async upload(contentType, filename, data, signal) {
      const path = "/_matrix/media/v3/upload"
      const value = await api.call({
        method: "POST",
        path,
        query: { filename },
        body: { kind: "bytes", type: contentType, data },
        timeoutMs: MEDIA_TIMEOUT_MS,
        signal,
      })
      return parsed(path, UploadSchema, value)
    },
    async createRoom(request, signal) {
      const body = {
        ...(request.name === undefined ? {} : { name: request.name }),
        ...(request.topic === undefined ? {} : { topic: request.topic }),
        ...(request.invite === undefined || request.invite.length === 0
          ? {}
          : { invite: [...request.invite] }),
        preset: request.preset,
        visibility: request.visibility,
        ...(request.isDirect === true ? { is_direct: true } : {}),
      }
      const path = "/_matrix/client/v3/createRoom"
      const value = await api.call({
        method: "POST",
        path,
        body: { kind: "json", value: asJson(body) },
        signal,
      })
      return parsed(path, CreateRoomSchema, value)
    },
    async join(roomIdOrAlias, via, signal) {
      const path = `/_matrix/client/v3/join/${encodeURIComponent(roomIdOrAlias)}`
      const servers = via === undefined || via.length === 0 ? undefined : [...via]
      const value = await api.call({
        method: "POST",
        path,
        query: queryOf({ via: servers }),
        body: { kind: "json", value: {} },
        signal,
      })
      return parsed(path, CreateRoomSchema, value).room_id
    },
    async leave(roomId, signal) {
      const path = roomPath(roomId, "leave")
      await api.call({ method: "POST", path, body: { kind: "json", value: {} }, signal })
    },
    async accountData(userId, type, signal) {
      const path = `/_matrix/client/v3/user/${encodeURIComponent(userId)}/account_data/${encodeURIComponent(type)}`
      try {
        const value = await api.call({ method: "GET", path, signal })
        return parsed(path, AccountDataSchema, value)
      } catch (error) {
        if (error instanceof MatrixError && error.failure.kind === "not-found") return undefined
        throw error
      }
    },
    async setAccountData(userId, type, content, signal) {
      const path = `/_matrix/client/v3/user/${encodeURIComponent(userId)}/account_data/${encodeURIComponent(type)}`
      await api.call({
        method: "PUT",
        path,
        body: { kind: "json", value: asJson(content) },
        signal,
      })
    },
  }
}
