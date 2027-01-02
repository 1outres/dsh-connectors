import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

export interface FakeMatrixUser {
  readonly id: string
  readonly token: string
  readonly displayName: string
  readonly avatarUrl?: string
  readonly guest?: boolean
}

export interface FakeMatrixEvent {
  readonly event_id: string
  readonly type: string
  readonly sender: string
  content: Record<string, unknown>
  readonly origin_server_ts: number
  readonly state_key?: string
  unsigned?: Record<string, unknown>
  readonly seq: number
}

export interface FakeRoom {
  readonly id: string
  name?: string
  alias?: string
  altAliases: string[]
  topic?: string
  readonly isPublic: boolean
  encryption?: string
  readonly events: FakeMatrixEvent[]
  readonly state: Map<string, FakeMatrixEvent>
}

export interface SeenCall {
  readonly method: string
  readonly path: string
  readonly query: Readonly<Record<string, string | readonly string[]>>
  readonly headers: Readonly<Record<string, string | string[] | undefined>>
  readonly body: Buffer
}

function queryOf(search: URLSearchParams): Record<string, string | readonly string[]> {
  const values: Record<string, string | string[]> = {}
  for (const [key, value] of search) {
    const current = values[key]
    if (current === undefined) values[key] = value
    else if (Array.isArray(current)) current.push(value)
    else values[key] = [current, value]
  }
  return values
}

export interface FakeFailure {
  readonly status: number
  readonly body?: unknown
  readonly text?: string
  readonly contentType?: string
  readonly headers?: Readonly<Record<string, string>>
}

export interface FakeRoomOptions {
  readonly id?: string
  readonly name?: string
  readonly alias?: string
  readonly altAliases?: readonly string[]
  readonly topic?: string
  readonly public?: boolean
  readonly encrypted?: boolean
  readonly creator?: string
  readonly members?: readonly string[]
  readonly invites?: readonly {
    readonly userId: string
    readonly sender?: string
    readonly isDirect?: boolean
  }[]
}

export interface FakeMatrixOptions {
  readonly redirectMedia?: boolean
  readonly defaultEncryption?: boolean
}

export const BOT: FakeMatrixUser = {
  id: "@bot:fake.test",
  token: "bot-token",
  displayName: "Bot",
}

export const ANN: FakeMatrixUser = {
  id: "@ann:fake.test",
  token: "ann-token",
  displayName: "Ann",
}

export const BOB: FakeMatrixUser = {
  id: "@bob:fake.test",
  token: "bob-token",
  displayName: "Bob",
}

export const GUEST: FakeMatrixUser = {
  id: "@guest:fake.test",
  token: "guest-token",
  displayName: "Guest",
  guest: true,
}

interface StoredMedia {
  readonly data: Uint8Array
  readonly contentType: string
  readonly filename: string
}

interface StoredAccountData {
  readonly content: Record<string, unknown>
  readonly seq: number
}

class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly errcode: string,
    readonly text: string,
  ) {
    super(text)
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const stateKeyOf = (type: string, stateKey: string): string => `${type}\u0000${stateKey}`

const patternMatches = (pattern: string, value: string): boolean => {
  if (pattern === "*") return true
  if (pattern.endsWith("*")) return value.startsWith(pattern.slice(0, -1))
  return pattern === value
}

const typeListOf = (value: unknown, key: string): readonly string[] | undefined => {
  if (!isRecord(value)) return undefined
  const list = value[key]
  if (!Array.isArray(list) || list.some((item) => typeof item !== "string")) return undefined
  return list as readonly string[]
}

const matchesType = (type: string, eventFilter: Record<string, unknown> | undefined): boolean => {
  if (eventFilter === undefined) return true
  const types = typeListOf(eventFilter, "types")
  const excluded = typeListOf(eventFilter, "not_types")
  if (types !== undefined && !types.some((pattern) => patternMatches(pattern, type))) return false
  if (excluded?.some((pattern) => patternMatches(pattern, type))) return false
  return true
}

const limitOf = (eventFilter: Record<string, unknown> | undefined): number | undefined => {
  if (eventFilter === undefined) return undefined
  const limit = eventFilter.limit
  return typeof limit === "number" && Number.isSafeInteger(limit) && limit > 0 ? limit : undefined
}

const threadRootOf = (event: FakeMatrixEvent): string | undefined => {
  const relates = event.content["m.relates_to"]
  if (!isRecord(relates)) return undefined
  if (relates.rel_type !== "m.thread") return undefined
  return typeof relates.event_id === "string" ? relates.event_id : undefined
}

const relatesToOf = (event: FakeMatrixEvent): Record<string, unknown> | undefined => {
  const relates = event.content["m.relates_to"]
  return isRecord(relates) ? relates : undefined
}

const membershipOf = (room: FakeRoom, userId: string): string | undefined => {
  const event = room.state.get(stateKeyOf("m.room.member", userId))
  const membership = event?.content.membership
  return typeof membership === "string" ? membership : undefined
}

const memberEventOf = (room: FakeRoom, userId: string): FakeMatrixEvent | undefined =>
  room.state.get(stateKeyOf("m.room.member", userId))

const streamTokenOf = (value: string | null): number | undefined => {
  if (value === null) return undefined
  if (!/^\d+$/.test(value)) throw new Refusal(400, "M_INVALID_PARAM", "Invalid since token.")
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed))
    throw new Refusal(400, "M_INVALID_PARAM", "Invalid since token.")
  return parsed
}

export function createFakeMatrix(options: FakeMatrixOptions = {}) {
  let clock = Date.parse("2026-12-01T00:00:00Z") - 1000
  let sequence = 0
  let eventSerial = 0
  let roomSerial = 0
  let mediaSerial = 0
  let redirectMedia = options.redirectMedia === true
  let defaultEncryption = options.defaultEncryption === true
  const users: FakeMatrixUser[] = [BOT, ANN, BOB, GUEST]
  const rooms = new Map<string, FakeRoom>()
  const aliases = new Map<string, string>()
  const accountData = new Map<string, Map<string, StoredAccountData>>()
  const media = new Map<string, StoredMedia>()
  const seen: SeenCall[] = []
  const cdnSeen: SeenCall[] = []
  const failures: {
    readonly method: string
    readonly path: string
    readonly failure: FakeFailure
  }[] = []
  let origin = ""
  let cdnOrigin = ""

  const now = (): number => {
    clock += 1000
    return clock
  }

  const userOfId = (userId: string): FakeMatrixUser | undefined =>
    users.find((user) => user.id === userId)

  const userOfToken = (token: string): FakeMatrixUser | undefined =>
    users.find((user) => user.token === token)

  const roomOf = (roomId: string): FakeRoom => {
    const room = rooms.get(roomId)
    if (room === undefined) throw new Refusal(404, "M_NOT_FOUND", "Room not found.")
    return room
  }

  const eventOf = (room: FakeRoom, eventId: string): FakeMatrixEvent => {
    const event = room.events.find((item) => item.event_id === eventId)
    if (event === undefined) throw new Refusal(404, "M_NOT_FOUND", "Event not found.")
    return event
  }

  const addEvent = (
    room: FakeRoom,
    input: {
      readonly type: string
      readonly sender: string
      readonly content: Record<string, unknown>
      readonly stateKey?: string
      readonly originServerTs?: number
    },
  ): FakeMatrixEvent => {
    const event: FakeMatrixEvent = {
      event_id: `$e${++eventSerial}:fake.test`,
      type: input.type,
      sender: input.sender,
      content: input.content,
      origin_server_ts: input.originServerTs ?? now(),
      seq: ++sequence,
      ...(input.stateKey === undefined ? {} : { state_key: input.stateKey }),
    }
    room.events.push(event)
    if (input.stateKey !== undefined) room.state.set(stateKeyOf(input.type, input.stateKey), event)
    if (input.type === "m.room.name" && typeof input.content.name === "string") {
      room.name = input.content.name
    }
    if (input.type === "m.room.canonical_alias" && typeof input.content.alias === "string") {
      room.alias = input.content.alias
      aliases.set(input.content.alias, room.id)
      if (Array.isArray(input.content.alt_aliases)) {
        room.altAliases = input.content.alt_aliases.filter(
          (item): item is string => typeof item === "string",
        )
      }
    }
    if (input.type === "m.room.topic" && typeof input.content.topic === "string") {
      room.topic = input.content.topic
    }
    if (input.type === "m.room.encryption") {
      room.encryption =
        typeof input.content.algorithm === "string"
          ? input.content.algorithm
          : "m.megolm.v1.aes-sha2"
    }
    return event
  }

  const addState = (
    room: FakeRoom,
    type: string,
    stateKey: string,
    sender: string,
    content: Record<string, unknown>,
  ): FakeMatrixEvent => addEvent(room, { type, sender, content, stateKey })

  const addMembership = (
    room: FakeRoom,
    userId: string,
    membership: "join" | "invite" | "leave" | "ban",
    sender: string,
    extra: Record<string, unknown> = {},
  ): FakeMatrixEvent => addState(room, "m.room.member", userId, sender, { membership, ...extra })

  const addRoom = (options: FakeRoomOptions = {}): FakeRoom => {
    const id = options.id ?? `!room${++roomSerial}:fake.test`
    if (rooms.has(id)) throw new Error(`the fake room ${id} already exists`)
    const creator = options.creator ?? BOT.id
    const room: FakeRoom = {
      id,
      isPublic: options.public === true,
      altAliases: [...(options.altAliases ?? [])],
      events: [],
      state: new Map(),
      ...(options.name === undefined ? {} : { name: options.name }),
      ...(options.alias === undefined ? {} : { alias: options.alias }),
      ...(options.topic === undefined ? {} : { topic: options.topic }),
      ...(options.encrypted === true ? { encryption: "m.megolm.v1.aes-sha2" } : {}),
    }
    rooms.set(id, room)
    addMembership(room, creator, "join", creator)
    if (options.encrypted === true) {
      addState(room, "m.room.encryption", "", creator, {
        algorithm: "m.megolm.v1.aes-sha2",
      })
    }
    if (options.name !== undefined) {
      addState(room, "m.room.name", "", creator, { name: options.name })
    }
    if (options.topic !== undefined) {
      addState(room, "m.room.topic", "", creator, { topic: options.topic })
    }
    if (options.alias !== undefined) {
      aliases.set(options.alias, id)
      addState(room, "m.room.canonical_alias", "", creator, {
        alias: options.alias,
        alt_aliases: room.altAliases,
      })
    }
    for (const member of options.members ?? []) {
      if (member !== creator) addMembership(room, member, "join", member)
    }
    for (const invite of options.invites ?? []) {
      addMembership(room, invite.userId, "invite", invite.sender ?? creator, {
        ...(invite.isDirect === true ? { is_direct: true } : {}),
      })
    }
    return room
  }

  const threadRepliesOf = (room: FakeRoom, rootId: string): readonly FakeMatrixEvent[] =>
    room.events.filter((event) => threadRootOf(event) === rootId)

  const presentEvent = (
    room: FakeRoom,
    event: FakeMatrixEvent,
    userId: string,
    withRelations = true,
  ): Record<string, unknown> => {
    const presented: Record<string, unknown> = {
      event_id: event.event_id,
      type: event.type,
      sender: event.sender,
      room_id: room.id,
      content: structuredClone(event.content),
      origin_server_ts: event.origin_server_ts,
      seq: event.seq,
      ...(event.state_key === undefined ? {} : { state_key: event.state_key }),
      ...(event.unsigned === undefined ? {} : { unsigned: structuredClone(event.unsigned) }),
    }
    if (withRelations) {
      const replies = threadRepliesOf(room, event.event_id)
      if (replies.length > 0) {
        const latest = replies.at(-1)
        if (latest !== undefined) {
          const unsigned = isRecord(presented.unsigned) ? presented.unsigned : {}
          const relations = isRecord(unsigned["m.relations"]) ? unsigned["m.relations"] : {}
          presented.unsigned = {
            ...unsigned,
            "m.relations": {
              ...relations,
              "m.thread": {
                latest_event: presentEvent(room, latest, userId, false),
                count: replies.length,
                current_user_participated:
                  event.sender === userId || replies.some((reply) => reply.sender === userId),
              },
            },
          }
        }
      }
    }
    return presented
  }

  const strippedState = (room: FakeRoom): Record<string, unknown>[] => {
    const wanted = [
      "m.room.create",
      "m.room.name",
      "m.room.canonical_alias",
      "m.room.encryption",
      "m.room.join_rules",
    ]
    const events = [...room.state.values()].filter((event) => wanted.includes(event.type))
    return events.map((event) => ({
      type: event.type,
      state_key: event.state_key ?? "",
      sender: event.sender,
      content: structuredClone(event.content),
    }))
  }

  const accountDataOf = (userId: string, type: string): Record<string, unknown> | undefined => {
    const entry = accountData.get(userId)?.get(type)
    return entry === undefined ? undefined : structuredClone(entry.content)
  }

  const setAccountData = (userId: string, type: string, content: Record<string, unknown>): void => {
    const map = accountData.get(userId) ?? new Map<string, StoredAccountData>()
    map.set(type, { content: structuredClone(content), seq: ++sequence })
    accountData.set(userId, map)
  }

  const storeMedia = (data: Uint8Array, contentType: string, filename: string): string => {
    const mediaId = `media${++mediaSerial}`
    media.set(mediaId, { data: new Uint8Array(data), contentType, filename })
    return `mxc://fake.test/${mediaId}`
  }

  const threadRootsOf = (room: FakeRoom): readonly FakeMatrixEvent[] => {
    const byRoot = new Map<string, FakeMatrixEvent[]>()
    for (const event of room.events) {
      const root = threadRootOf(event)
      if (root === undefined) continue
      const list = byRoot.get(root) ?? []
      list.push(event)
      byRoot.set(root, list)
    }
    return [...byRoot.entries()]
      .flatMap(([rootId, replies]) => {
        const root = room.events.find((event) => event.event_id === rootId)
        if (root === undefined || replies.length === 0) return []
        return [
          {
            root,
            latestSeq: replies.at(-1)?.seq ?? 0,
          },
        ]
      })
      .sort((left, right) => right.latestSeq - left.latestSeq)
      .map((entry) => entry.root)
  }

  const authOf = (request: IncomingMessage): FakeMatrixUser | undefined => {
    const header = request.headers.authorization
    if (typeof header !== "string") return undefined
    const match = /^Bearer (.+)$/.exec(header)
    return match === null ? undefined : userOfToken(match[1] ?? "")
  }

  const sendJson = (
    response: ServerResponse,
    status: number,
    value: unknown,
    headers: Readonly<Record<string, string>> = {},
  ): void => {
    response.writeHead(status, { "content-type": "application/json", ...headers })
    response.end(JSON.stringify(value))
  }

  const sendError = (
    response: ServerResponse,
    status: number,
    errcode: string,
    error: string,
  ): void => {
    sendJson(response, status, { errcode, error })
  }

  const sendFailure = (response: ServerResponse, failure: FakeFailure): void => {
    if (failure.text !== undefined) {
      response.writeHead(failure.status, {
        "content-type": failure.contentType ?? "text/plain",
        ...(failure.headers ?? {}),
      })
      response.end(failure.text)
      return
    }
    sendJson(response, failure.status, failure.body ?? {}, failure.headers ?? {})
  }

  const takeFailure = (method: string, path: string): FakeFailure | undefined => {
    const index = failures.findIndex((item) => item.method === method && item.path === path)
    if (index < 0) return undefined
    const [found] = failures.splice(index, 1)
    return found?.failure
  }

  const jsonBodyOf = (body: Buffer): Record<string, unknown> => {
    let value: unknown
    try {
      value = JSON.parse(body.toString("utf8") || "{}")
    } catch {
      throw new Refusal(400, "M_NOT_JSON", "The body is not JSON.")
    }
    if (!isRecord(value)) throw new Refusal(400, "M_BAD_JSON", "The body is not an object.")
    return value
  }

  const filterOf = (query: URLSearchParams): Record<string, unknown> => {
    const raw = query.get("filter")
    if (raw === null || raw === "" || !raw.startsWith("{")) return {}
    try {
      const value: unknown = JSON.parse(raw)
      return isRecord(value) ? value : {}
    } catch {
      throw new Refusal(400, "M_INVALID_PARAM", "The filter is not JSON.")
    }
  }

  const syncAnswer = (
    user: FakeMatrixUser,
    since: number | undefined,
    filter: Record<string, unknown>,
  ): Record<string, unknown> => {
    const roomsOut: Record<string, unknown> = { join: {}, invite: {}, leave: {} }
    const roomFilter = isRecord(filter.room) ? filter.room : {}
    const onlyRooms = typeListOf(roomFilter, "rooms")
    const notRooms = typeListOf(roomFilter, "not_rooms") ?? []
    const timelineFilter = isRecord(roomFilter.timeline) ? roomFilter.timeline : undefined
    const stateFilter = isRecord(roomFilter.state) ? roomFilter.state : undefined
    const joinOut: Record<string, unknown> = {}
    const inviteOut: Record<string, unknown> = {}
    const leaveOut: Record<string, unknown> = {}
    for (const room of rooms.values()) {
      if (onlyRooms !== undefined && !onlyRooms.includes(room.id)) continue
      if (notRooms.includes(room.id)) continue
      const member = memberEventOf(room, user.id)
      if (member === undefined) continue
      const membership = membershipOf(room, user.id)
      if (membership === "join") {
        const joinSeq = member.seq
        const isNewJoin = since === undefined || joinSeq > since
        const candidates = room.events
          .filter((event) => since === undefined || event.seq > since)
          .filter((event) => matchesType(event.type, timelineFilter))
        const limit = limitOf(timelineFilter) ?? (since === undefined ? 10 : undefined)
        const limited = limit !== undefined && candidates.length > limit
        const timelineEvents = limited ? candidates.slice(-limit) : candidates
        const stateEvents = (
          isNewJoin
            ? [...room.state.values()]
            : [...room.state.values()].filter((event) => event.seq > since)
        ).filter((event) => matchesType(event.type, stateFilter))
        const joinedIds = [...room.state.values()]
          .filter((event) => event.type === "m.room.member")
          .filter((event) => event.content.membership === "join")
          .map((event) => event.state_key ?? "")
        const invitedIds = [...room.state.values()]
          .filter((event) => event.type === "m.room.member")
          .filter((event) => event.content.membership === "invite")
          .map((event) => event.state_key ?? "")
        const heroes = [...joinedIds, ...invitedIds].filter((id) => id !== user.id).slice(0, 5)
        joinOut[room.id] = {
          timeline: {
            events: timelineEvents.map((event) => presentEvent(room, event, user.id)),
            ...(limited ? { limited: true, prev_batch: String(timelineEvents[0]?.seq ?? 0) } : {}),
          },
          state: {
            events: stateEvents.map((event) => presentEvent(room, event, user.id)),
          },
          ...(stateFilter?.lazy_load_members === true
            ? {
                summary: {
                  "m.heroes": heroes,
                  "m.joined_member_count": joinedIds.length,
                  "m.invited_member_count": invitedIds.length,
                },
              }
            : {}),
        }
        continue
      }
      if (membership === "invite") {
        if (since !== undefined && member.seq <= since) continue
        const events = strippedState(room)
        events.push({
          type: "m.room.member",
          state_key: user.id,
          sender: member.sender,
          content: structuredClone(member.content),
        })
        inviteOut[room.id] = { invite_state: { events } }
        continue
      }
      if (membership === "leave" || membership === "ban") {
        if (since !== undefined && member.seq > since) leaveOut[room.id] = {}
      }
    }
    roomsOut.join = joinOut
    roomsOut.invite = inviteOut
    roomsOut.leave = leaveOut
    const accountFilter = isRecord(filter.account_data) ? filter.account_data : undefined
    const dataEvents: Record<string, unknown>[] = []
    for (const [type, entry] of accountData.get(user.id) ?? new Map<string, StoredAccountData>()) {
      if (since !== undefined && entry.seq <= since) continue
      if (!matchesType(type, accountFilter)) continue
      dataEvents.push({ type, content: structuredClone(entry.content) })
    }
    return {
      next_batch: String(sequence),
      rooms: roomsOut,
      account_data: { events: dataEvents },
    }
  }

  const messagesAnswer = (
    room: FakeRoom,
    user: FakeMatrixUser,
    query: URLSearchParams,
  ): Record<string, unknown> => {
    if (membershipOf(room, user.id) !== "join") {
      throw new Refusal(403, "M_FORBIDDEN", "You are not in this room.")
    }
    const dir = query.get("dir")
    if (dir !== "b") throw new Refusal(400, "M_INVALID_PARAM", "Only dir=b is supported.")
    const from = streamTokenOf(query.get("from"))
    const limit = Number(query.get("limit") ?? "10")
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new Refusal(400, "M_INVALID_PARAM", "limit must be positive.")
    }
    const filter = filterOf(query)
    const matching = room.events
      .filter((event) => (from === undefined ? true : event.seq < from))
      .filter((event) => matchesType(event.type, filter))
    const page = matching.slice(-limit)
    const chunk = [...page].reverse().map((event) => presentEvent(room, event, user.id))
    const older = matching.length > page.length
    const oldest = page[0]
    return {
      start: String(from ?? sequence),
      chunk,
      ...(older && oldest !== undefined ? { end: String(oldest.seq) } : {}),
      state: [],
    }
  }

  const relationsAnswer = (
    room: FakeRoom,
    user: FakeMatrixUser,
    parentId: string,
    relType: string | undefined,
    query: URLSearchParams,
  ): Record<string, unknown> => {
    if (membershipOf(room, user.id) !== "join") {
      throw new Refusal(403, "M_FORBIDDEN", "You are not in this room.")
    }
    const parent = room.events.find((event) => event.event_id === parentId)
    if (parent === undefined) throw new Refusal(404, "M_NOT_FOUND", "Event not found.")
    const from = streamTokenOf(query.get("from"))
    const limit = Number(query.get("limit") ?? "20")
    const dir = query.get("dir") ?? "b"
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new Refusal(400, "M_INVALID_PARAM", "limit must be positive.")
    }
    const matching = room.events.filter((event) => {
      const relates = relatesToOf(event)
      if (relates === undefined) return false
      if (relates.event_id !== parentId) return false
      if (relType !== undefined && relates.rel_type !== relType) return false
      return from === undefined ? true : event.seq < from
    })
    const ordered = dir === "f" ? matching.slice(0, limit) : matching.slice(-limit).reverse()
    const chunk = ordered.map((event) => presentEvent(room, event, user.id))
    const older = dir === "b" && matching.length > ordered.length
    const oldest = ordered.at(-1)
    return {
      chunk,
      ...(older && oldest !== undefined ? { next_batch: String(oldest.seq) } : {}),
      prev_batch: String(from ?? 0),
    }
  }

  const threadsAnswer = (
    room: FakeRoom,
    user: FakeMatrixUser,
    query: URLSearchParams,
  ): Record<string, unknown> => {
    if (membershipOf(room, user.id) !== "join") {
      throw new Refusal(403, "M_FORBIDDEN", "You are not in this room.")
    }
    const include = query.get("include") ?? "all"
    const from = Number(query.get("from") ?? "0")
    const limit = Number(query.get("limit") ?? "20")
    const all = threadRootsOf(room).filter((root) => {
      if (include !== "participated") return true
      const replies = threadRepliesOf(room, root.event_id)
      return root.sender === user.id || replies.some((reply) => reply.sender === user.id)
    })
    const page = all.slice(from, from + limit)
    return {
      chunk: page.map((event) => presentEvent(room, event, user.id)),
      ...(all.length > from + limit ? { next_batch: String(from + limit) } : {}),
    }
  }

  const searchAnswer = (
    user: FakeMatrixUser,
    query: URLSearchParams,
    body: Record<string, unknown>,
  ): Record<string, unknown> => {
    const categories = isRecord(body.search_categories) ? body.search_categories : {}
    const roomEvents = isRecord(categories.room_events) ? categories.room_events : {}
    const term =
      typeof roomEvents.search_term === "string" ? roomEvents.search_term.toLowerCase() : ""
    const filter = isRecord(roomEvents.filter) ? roomEvents.filter : {}
    const onlyRooms = typeListOf(filter, "rooms")
    const limit = limitOf(filter) ?? 10
    const offset = Number(query.get("next_batch") ?? "0")
    const matches = [...rooms.values()]
      .filter((room) => membershipOf(room, user.id) === "join")
      .filter((room) => onlyRooms === undefined || onlyRooms.includes(room.id))
      .flatMap((room) =>
        room.events
          .filter((event) => event.type === "m.room.message")
          .filter((event) => {
            const text = event.content.body
            return typeof text === "string" && text.toLowerCase().includes(term)
          })
          .map((event) => ({ room, event })),
      )
      .sort((left, right) => right.event.seq - left.event.seq)
    const page = matches.slice(offset, offset + limit)
    return {
      search_categories: {
        room_events: {
          count: matches.length,
          results: page.map(({ room, event }) => ({
            rank: 1,
            result: presentEvent(room, event, user.id),
            context: {},
          })),
          ...(matches.length > offset + limit ? { next_batch: String(offset + limit) } : {}),
        },
      },
    }
  }

  const stateAnswer = (
    room: FakeRoom,
    user: FakeMatrixUser,
    type: string,
    stateKey: string,
  ): Record<string, unknown> => {
    if (membershipOf(room, user.id) !== "join") {
      throw new Refusal(403, "M_FORBIDDEN", "You are not in this room.")
    }
    const event = room.state.get(stateKeyOf(type, stateKey))
    if (event === undefined) throw new Refusal(404, "M_NOT_FOUND", "State event not found.")
    return structuredClone(event.content)
  }

  const joinedMembersAnswer = (room: FakeRoom, user: FakeMatrixUser): Record<string, unknown> => {
    if (membershipOf(room, user.id) !== "join") {
      throw new Refusal(403, "M_FORBIDDEN", "You are not in this room.")
    }
    const joined: Record<string, unknown> = {}
    for (const event of room.state.values()) {
      if (event.type !== "m.room.member" || event.content.membership !== "join") continue
      const id = event.state_key ?? ""
      const member = userOfId(id)
      joined[id] = {
        display_name: member?.displayName ?? id,
        ...(member?.avatarUrl === undefined ? {} : { avatar_url: member.avatarUrl }),
      }
    }
    return { joined }
  }

  const sendAnswer = (
    room: FakeRoom,
    user: FakeMatrixUser,
    type: string,
    body: Buffer,
  ): Record<string, unknown> => {
    if (membershipOf(room, user.id) !== "join") {
      throw new Refusal(403, "M_FORBIDDEN", "You are not in this room.")
    }
    const content = jsonBodyOf(body)
    const event = addEvent(room, { type, sender: user.id, content })
    return { event_id: event.event_id }
  }

  const redactAnswer = (
    room: FakeRoom,
    user: FakeMatrixUser,
    eventId: string,
    body: Buffer,
  ): Record<string, unknown> => {
    if (membershipOf(room, user.id) !== "join") {
      throw new Refusal(403, "M_FORBIDDEN", "You are not in this room.")
    }
    const target = eventOf(room, eventId)
    const payload = jsonBodyOf(body)
    const reason = typeof payload.reason === "string" ? payload.reason : undefined
    const redaction = addEvent(room, {
      type: "m.room.redaction",
      sender: user.id,
      content: { redacts: eventId, ...(reason === undefined ? {} : { reason }) },
    })
    target.content = {}
    target.unsigned = {
      ...(target.unsigned ?? {}),
      redacted_because: {
        event_id: redaction.event_id,
        sender: user.id,
        origin_server_ts: redaction.origin_server_ts,
        type: "m.room.redaction",
        content: { redacts: eventId, ...(reason === undefined ? {} : { reason }) },
      },
    }
    return { event_id: redaction.event_id }
  }

  const createRoomAnswer = (user: FakeMatrixUser, body: Buffer): Record<string, unknown> => {
    const payload = jsonBodyOf(body)
    const preset = typeof payload.preset === "string" ? payload.preset : ""
    const visibility = typeof payload.visibility === "string" ? payload.visibility : ""
    const isPublic = preset === "public_chat" || visibility === "public"
    const invite = Array.isArray(payload.invite)
      ? payload.invite.filter((id): id is string => typeof id === "string")
      : []
    const room = addRoom({
      ...(typeof payload.name === "string" ? { name: payload.name } : {}),
      ...(typeof payload.topic === "string" ? { topic: payload.topic } : {}),
      public: isPublic,
      encrypted: defaultEncryption,
      creator: user.id,
      invites: invite.map((userId) => ({
        userId,
        sender: user.id,
        isDirect: payload.is_direct === true,
      })),
    })
    return { room_id: room.id }
  }

  const joinAnswer = (user: FakeMatrixUser, target: string): Record<string, unknown> => {
    let roomId = target
    if (target.startsWith("#")) {
      const resolved = aliases.get(target)
      if (resolved === undefined) throw new Refusal(404, "M_NOT_FOUND", "Room alias not found.")
      roomId = resolved
    }
    const room = roomOf(roomId)
    const membership = membershipOf(room, user.id)
    if (membership !== "join") {
      if (membership !== "invite" && !room.isPublic) {
        throw new Refusal(403, "M_FORBIDDEN", "You are not invited to this room.")
      }
      addMembership(room, user.id, "join", user.id)
    }
    return { room_id: room.id }
  }

  const leaveAnswer = (room: FakeRoom, user: FakeMatrixUser): Record<string, unknown> => {
    const membership = membershipOf(room, user.id)
    if (membership === "join" || membership === "invite") {
      addMembership(room, user.id, "leave", user.id)
    }
    return {}
  }

  const answerOf = (
    user: FakeMatrixUser,
    method: string,
    path: string,
    query: URLSearchParams,
    body: Buffer,
  ):
    | { readonly status: number; readonly json?: unknown }
    | { readonly bytes: Uint8Array; readonly contentType: string }
    | { readonly redirect: string } => {
    if (method === "GET" && path === "/_matrix/client/v3/account/whoami") {
      return {
        status: 200,
        json: {
          user_id: user.id,
          device_id: "FAKE",
          ...(user.guest === true ? { is_guest: true } : {}),
        },
      }
    }
    if (method === "GET" && path === "/_matrix/client/v3/sync") {
      const since = streamTokenOf(query.get("since"))
      return { status: 200, json: syncAnswer(user, since, filterOf(query)) }
    }
    const messages = /^\/_matrix\/client\/v3\/rooms\/([^/]+)\/messages$/.exec(path)
    if (method === "GET" && messages !== null) {
      return {
        status: 200,
        json: messagesAnswer(roomOf(decodeURIComponent(messages[1] ?? "")), user, query),
      }
    }
    const singleEvent = /^\/_matrix\/client\/v3\/rooms\/([^/]+)\/event\/([^/]+)$/.exec(path)
    if (method === "GET" && singleEvent !== null) {
      const room = roomOf(decodeURIComponent(singleEvent[1] ?? ""))
      if (membershipOf(room, user.id) !== "join") {
        throw new Refusal(403, "M_FORBIDDEN", "You are not in this room.")
      }
      const event = eventOf(room, decodeURIComponent(singleEvent[2] ?? ""))
      return { status: 200, json: presentEvent(room, event, user.id) }
    }
    const state = /^\/_matrix\/client\/v3\/rooms\/([^/]+)\/state\/([^/]+)(?:\/([^/]*))?$/.exec(path)
    if (method === "GET" && state !== null) {
      return {
        status: 200,
        json: stateAnswer(
          roomOf(decodeURIComponent(state[1] ?? "")),
          user,
          decodeURIComponent(state[2] ?? ""),
          decodeURIComponent(state[3] ?? ""),
        ),
      }
    }
    const joined = /^\/_matrix\/client\/v3\/rooms\/([^/]+)\/joined_members$/.exec(path)
    if (method === "GET" && joined !== null) {
      return {
        status: 200,
        json: joinedMembersAnswer(roomOf(decodeURIComponent(joined[1] ?? "")), user),
      }
    }
    const relations =
      /^\/_matrix\/client\/v1\/rooms\/([^/]+)\/relations\/([^/]+)(?:\/([^/]+))?$/.exec(path)
    if (method === "GET" && relations !== null) {
      return {
        status: 200,
        json: relationsAnswer(
          roomOf(decodeURIComponent(relations[1] ?? "")),
          user,
          decodeURIComponent(relations[2] ?? ""),
          relations[3] === undefined ? undefined : decodeURIComponent(relations[3]),
          query,
        ),
      }
    }
    const threads = /^\/_matrix\/client\/v1\/rooms\/([^/]+)\/threads$/.exec(path)
    if (method === "GET" && threads !== null) {
      return {
        status: 200,
        json: threadsAnswer(roomOf(decodeURIComponent(threads[1] ?? "")), user, query),
      }
    }
    if (method === "GET" && path === "/_matrix/client/v3/search") {
      return { status: 200, json: searchAnswer(user, query, {}) }
    }
    if (method === "POST" && path === "/_matrix/client/v3/search") {
      return { status: 200, json: searchAnswer(user, query, jsonBodyOf(body)) }
    }
    const profile = /^\/_matrix\/client\/v3\/profile\/([^/]+)$/.exec(path)
    if (method === "GET" && profile !== null) {
      const target = userOfId(decodeURIComponent(profile[1] ?? ""))
      if (target === undefined) throw new Refusal(404, "M_NOT_FOUND", "Profile not found.")
      return {
        status: 200,
        json: {
          displayname: target.displayName,
          ...(target.avatarUrl === undefined ? {} : { avatar_url: target.avatarUrl }),
        },
      }
    }
    const account = /^\/_matrix\/client\/v3\/user\/([^/]+)\/account_data\/([^/]+)$/.exec(path)
    if (account !== null) {
      const target = decodeURIComponent(account[1] ?? "")
      const type = decodeURIComponent(account[2] ?? "")
      if (target !== user.id) throw new Refusal(403, "M_FORBIDDEN", "Not your account data.")
      if (method === "GET") {
        const content = accountDataOf(target, type)
        if (content === undefined) throw new Refusal(404, "M_NOT_FOUND", "Account data not found.")
        return { status: 200, json: content }
      }
      if (method === "PUT") {
        setAccountData(target, type, jsonBodyOf(body))
        return { status: 200, json: {} }
      }
    }
    const download = /^\/_matrix\/client\/v1\/media\/download\/([^/]+)\/([^/]+)$/.exec(path)
    if (method === "GET" && download !== null) {
      const serverName = decodeURIComponent(download[1] ?? "")
      const mediaId = decodeURIComponent(download[2] ?? "")
      const item = media.get(mediaId)
      if (item === undefined) throw new Refusal(404, "M_NOT_FOUND", "Media not found.")
      if (redirectMedia)
        return {
          redirect: `${cdnOrigin}/media/${encodeURIComponent(serverName)}/${encodeURIComponent(mediaId)}`,
        }
      return { bytes: item.data, contentType: item.contentType }
    }
    const send = /^\/_matrix\/client\/v3\/rooms\/([^/]+)\/send\/([^/]+)\/([^/]+)$/.exec(path)
    if (method === "PUT" && send !== null) {
      return {
        status: 200,
        json: sendAnswer(
          roomOf(decodeURIComponent(send[1] ?? "")),
          user,
          decodeURIComponent(send[2] ?? ""),
          body,
        ),
      }
    }
    const redact = /^\/_matrix\/client\/v3\/rooms\/([^/]+)\/redact\/([^/]+)\/([^/]+)$/.exec(path)
    if (method === "PUT" && redact !== null) {
      return {
        status: 200,
        json: redactAnswer(
          roomOf(decodeURIComponent(redact[1] ?? "")),
          user,
          decodeURIComponent(redact[2] ?? ""),
          body,
        ),
      }
    }
    if (method === "POST" && path === "/_matrix/client/v3/createRoom") {
      return { status: 200, json: createRoomAnswer(user, body) }
    }
    const join = /^\/_matrix\/client\/v3\/join\/([^/]+)$/.exec(path)
    if (method === "POST" && join !== null) {
      return { status: 200, json: joinAnswer(user, decodeURIComponent(join[1] ?? "")) }
    }
    const leave = /^\/_matrix\/client\/v3\/rooms\/([^/]+)\/leave$/.exec(path)
    if (method === "POST" && leave !== null) {
      return { status: 200, json: leaveAnswer(roomOf(decodeURIComponent(leave[1] ?? "")), user) }
    }
    throw new Refusal(404, "M_UNRECOGNIZED", "Unrecognized request.")
  }

  const handle = async (
    request: IncomingMessage,
    response: ServerResponse,
    body: Buffer,
  ): Promise<void> => {
    const method = request.method ?? "GET"
    const target = new URL(request.url ?? "/", "http://fake.test")
    const path = target.pathname
    if (path.startsWith("/not-matrix/")) {
      response.writeHead(200, { "content-type": "text/html" })
      response.end("<html><body>Not Matrix</body></html>")
      return
    }
    if (path.startsWith("/moved/")) {
      response.writeHead(301, {
        location: "https://matrix.example.org/_matrix/client/v3/account/whoami",
      })
      response.end()
      return
    }
    seen.push({
      method,
      path,
      query: queryOf(target.searchParams),
      headers: request.headers,
      body,
    })
    const user = authOf(request)
    if (user === undefined) {
      sendError(response, 401, "M_UNKNOWN_TOKEN", "Unrecognised access token.")
      return
    }
    const failure = takeFailure(method, path)
    if (failure !== undefined) {
      sendFailure(response, failure)
      return
    }
    try {
      if (method === "POST" && path === "/_matrix/media/v3/upload") {
        const contentType = request.headers["content-type"]
        if (contentType === undefined) throw new Refusal(400, "M_MISSING_PARAM", "No content type.")
        sendJson(response, 200, {
          content_uri: storeMedia(body, contentType, target.searchParams.get("filename") ?? "file"),
        })
        return
      }
      const answer = answerOf(user, method, path, target.searchParams, body)
      if ("redirect" in answer) {
        response.writeHead(307, { location: answer.redirect })
        response.end()
        return
      }
      if ("bytes" in answer) {
        response.writeHead(200, {
          "content-type": answer.contentType,
          "content-length": String(answer.bytes.byteLength),
        })
        response.end(Buffer.from(answer.bytes))
        return
      }
      sendJson(response, answer.status, answer.json)
    } catch (error) {
      if (error instanceof Refusal) {
        sendError(response, error.status, error.errcode, error.text)
        return
      }
      sendError(response, 500, "M_UNKNOWN", "The fake server failed.")
    }
  }

  const home = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => {
      handle(request, response, Buffer.concat(chunks)).catch(() => {
        sendError(response, 500, "M_UNKNOWN", "The fake server failed.")
      })
    })
  })

  const cdn = createServer((request, response) => {
    const target = new URL(request.url ?? "/", "http://cdn.test")
    const path = target.pathname
    cdnSeen.push({
      method: request.method ?? "GET",
      path,
      query: queryOf(target.searchParams),
      headers: request.headers,
      body: Buffer.alloc(0),
    })
    const match = /^\/media\/([^/]+)\/([^/]+)$/.exec(path)
    const item = match === null ? undefined : media.get(decodeURIComponent(match[2] ?? ""))
    if (item === undefined) {
      response.writeHead(404, { "content-type": "text/plain" })
      response.end("not found")
      return
    }
    response.writeHead(200, {
      "content-type": item.contentType,
      "content-length": String(item.data.byteLength),
    })
    response.end(Buffer.from(item.data))
  })

  return {
    users,
    rooms,
    media,
    seen,
    aliases,
    addRoom,
    addEvent: (
      roomId: string,
      input: {
        readonly type: string
        readonly sender: string
        readonly content: Record<string, unknown>
        readonly stateKey?: string
        readonly originServerTs?: number
      },
    ) => addEvent(roomOf(roomId), input),
    addMessage: (
      roomId: string,
      sender: string,
      body: string,
      extra: Record<string, unknown> = {},
    ) =>
      addEvent(roomOf(roomId), {
        type: "m.room.message",
        sender,
        content: { msgtype: "m.text", body, ...extra },
      }),
    threadReply: (
      roomId: string,
      sender: string,
      rootId: string,
      body: string,
      extra: Record<string, unknown> = {},
    ) =>
      addEvent(roomOf(roomId), {
        type: "m.room.message",
        sender,
        content: {
          msgtype: "m.text",
          body,
          "m.relates_to": { rel_type: "m.thread", event_id: rootId },
          ...extra,
        },
      }),
    editMessage: (roomId: string, sender: string, eventId: string, body: string) =>
      addEvent(roomOf(roomId), {
        type: "m.room.message",
        sender,
        content: {
          msgtype: "m.text",
          body: `* ${body}`,
          "m.new_content": { msgtype: "m.text", body },
          "m.relates_to": { rel_type: "m.replace", event_id: eventId },
        },
      }),
    react: (roomId: string, sender: string, eventId: string, key: string) =>
      addEvent(roomOf(roomId), {
        type: "m.reaction",
        sender,
        content: { "m.relates_to": { rel_type: "m.annotation", event_id: eventId, key } },
      }),
    setName: (roomId: string, name: string, sender = BOT.id) =>
      addState(roomOf(roomId), "m.room.name", "", sender, { name }),
    setEncryption: (roomId: string, sender = BOT.id) =>
      addState(roomOf(roomId), "m.room.encryption", "", sender, {
        algorithm: "m.megolm.v1.aes-sha2",
      }),
    invite: (
      roomId: string,
      userId: string,
      sender: string,
      inviteOptions: { readonly isDirect?: boolean } = {},
    ) =>
      addMembership(roomOf(roomId), userId, "invite", sender, {
        ...(inviteOptions.isDirect === true ? { is_direct: true } : {}),
      }),
    join: (roomId: string, userId: string) => addMembership(roomOf(roomId), userId, "join", userId),
    leave: (roomId: string, userId: string) =>
      addMembership(roomOf(roomId), userId, "leave", userId),
    setAccountData,
    accountDataOf,
    storeMedia,
    threadRootsOf: (roomId: string) => threadRootsOf(roomOf(roomId)),
    failNext(method: string, path: string, failure: FakeFailure): void {
      failures.push({ method, path, failure })
    },
    calls: (path?: string) =>
      path === undefined ? seen : seen.filter((call) => call.path === path),
    cdnCalls: (path?: string) =>
      path === undefined ? cdnSeen : cdnSeen.filter((call) => call.path === path),
    bodyOf(method: string, path: string): Record<string, unknown> {
      const call = seen.filter((item) => item.method === method && item.path === path).at(-1)
      if (call === undefined) throw new Error(`${method} ${path} was not called`)
      return JSON.parse(call.body.toString("utf8") || "{}") as Record<string, unknown>
    },
    get url(): string {
      return origin
    },
    get cdnUrl(): string {
      return cdnOrigin
    },
    get redirectMedia(): boolean {
      return redirectMedia
    },
    set redirectMedia(value: boolean) {
      redirectMedia = value
    },
    get defaultEncryption(): boolean {
      return defaultEncryption
    },
    set defaultEncryption(value: boolean) {
      defaultEncryption = value
    },
    async listen(): Promise<string> {
      await Promise.all([
        new Promise<void>((resolve) => home.listen(0, "127.0.0.1", resolve)),
        new Promise<void>((resolve) => cdn.listen(0, "127.0.0.1", resolve)),
      ])
      origin = `http://127.0.0.1:${(home.address() as AddressInfo).port}`
      cdnOrigin = `http://127.0.0.1:${(cdn.address() as AddressInfo).port}`
      return origin
    },
    close: () =>
      new Promise<void>((resolve) => {
        home.closeAllConnections()
        cdn.closeAllConnections()
        home.close(() => {
          cdn.close(() => resolve())
        })
      }),
  }
}

export type FakeMatrix = ReturnType<typeof createFakeMatrix>
