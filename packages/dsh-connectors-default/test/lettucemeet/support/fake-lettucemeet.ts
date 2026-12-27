import { createServer, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"

export const OWNER_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLW93bmVyIn0.signature"

export interface FakeLettuceMeetUser {
  readonly id: string
  readonly name: string
  readonly email: string
}

export interface FakeLettuceMeetRespondent {
  readonly __typename: "User" | "AnonymousUser"
  readonly id?: string
  readonly name: string
  readonly email?: string
}

export interface FakeLettuceMeetRange {
  readonly start: string
  readonly end: string
}

export interface FakeLettuceMeetResponse {
  readonly id: string
  readonly user: FakeLettuceMeetRespondent
  availabilities: readonly FakeLettuceMeetRange[]
}

export interface FakeLettuceMeetPoll {
  readonly id: string
  title: string
  description: string | null
  type: number
  pollStartTime: string
  pollEndTime: string
  maxScheduledDurationMins: number | null
  timeZone: string | null
  pollDates: readonly string[]
  start: string | null
  end: string | null
  isScheduled: boolean
  createdAt: string
  updatedAt: string
  ownerId: string | null
  responses: FakeLettuceMeetResponse[]
}

export interface FakeLettuceMeetFailure {
  readonly status: number
  readonly body: string | Record<string, unknown>
  readonly headers?: Readonly<Record<string, string>>
}

export interface FakeLettuceMeetCall {
  readonly operationName: string
  readonly variables: unknown
  readonly authorization: string | undefined
  readonly query: string
}

export const OTHER_USER: FakeLettuceMeetUser = {
  id: "user-other",
  name: "Bob",
  email: "bob@example.com",
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function createFakeLettuceMeet(
  options: { readonly token?: string; readonly user?: FakeLettuceMeetUser } = {},
) {
  const token = options.token ?? OWNER_TOKEN
  const owner: FakeLettuceMeetUser = options.user ?? {
    id: "user-owner",
    name: "Alice",
    email: "alice@example.com",
  }
  const polls = new Map<string, FakeLettuceMeetPoll>()
  const failures = new Map<string, FakeLettuceMeetFailure[]>()
  const calls: FakeLettuceMeetCall[] = []
  let clock = Date.UTC(2026, 0, 1, 0, 0, 0)
  let pollCounter = 0
  let responseCounter = 0
  let origin = ""

  const tick = (): string => {
    clock += 60_000
    return new Date(clock).toISOString()
  }

  const addPoll = (
    input: Partial<FakeLettuceMeetPoll> & { readonly title: string } = { title: "Team sync" },
  ): FakeLettuceMeetPoll => {
    const id = input.id ?? `poll-${++pollCounter}`
    const createdAt = tick()
    const poll: FakeLettuceMeetPoll = {
      id,
      title: input.title,
      description: input.description ?? null,
      type: input.type ?? 0,
      pollStartTime: input.pollStartTime ?? "09:00:00.000Z",
      pollEndTime: input.pollEndTime ?? "17:00:00.000Z",
      maxScheduledDurationMins: input.maxScheduledDurationMins ?? null,
      timeZone: input.timeZone === undefined ? "Asia/Tokyo" : input.timeZone,
      pollDates: input.pollDates ?? ["2026-01-12"],
      start: input.start ?? null,
      end: input.end ?? null,
      isScheduled: input.isScheduled ?? false,
      createdAt,
      updatedAt: input.updatedAt ?? createdAt,
      ownerId: input.ownerId === undefined ? owner.id : input.ownerId,
      responses: [],
    }
    polls.set(id, poll)
    return poll
  }

  const addResponse = (
    pollId: string,
    input: {
      readonly id?: string
      readonly user?: FakeLettuceMeetRespondent
      readonly availabilities: readonly FakeLettuceMeetRange[]
    },
  ): FakeLettuceMeetResponse => {
    const poll = polls.get(pollId)
    if (poll === undefined) throw new Error(`no poll ${pollId}`)
    const response: FakeLettuceMeetResponse = {
      id: input.id ?? `response-${++responseCounter}`,
      user: input.user ?? {
        __typename: "User",
        id: OTHER_USER.id,
        name: OTHER_USER.name,
      },
      availabilities: input.availabilities,
    }
    poll.responses.push(response)
    poll.updatedAt = tick()
    return response
  }

  const changeResponse = (
    pollId: string,
    responseId: string,
    availabilities: readonly FakeLettuceMeetRange[],
  ): void => {
    const poll = polls.get(pollId)
    if (poll === undefined) throw new Error(`no poll ${pollId}`)
    const index = poll.responses.findIndex((response) => response.id === responseId)
    if (index < 0) throw new Error(`no response ${responseId}`)
    poll.responses[index] = {
      ...(poll.responses[index] as FakeLettuceMeetResponse),
      availabilities,
    }
    poll.updatedAt = tick()
  }

  const removeResponse = (pollId: string, responseId: string): void => {
    const poll = polls.get(pollId)
    if (poll === undefined) throw new Error(`no poll ${pollId}`)
    poll.responses = poll.responses.filter((response) => response.id !== responseId)
    poll.updatedAt = tick()
  }

  const schedule = (pollId: string, start: string | null, end: string | null): void => {
    const poll = polls.get(pollId)
    if (poll === undefined) throw new Error(`no poll ${pollId}`)
    poll.start = start
    poll.end = end
    poll.isScheduled = start !== null && end !== null
    poll.updatedAt = tick()
  }

  const failNext = (operationName: string, failure: FakeLettuceMeetFailure): void => {
    const list = failures.get(operationName) ?? []
    list.push(failure)
    failures.set(operationName, list)
  }

  const eventOf = (poll: FakeLettuceMeetPoll, viewer: FakeLettuceMeetUser | undefined) => ({
    id: poll.id,
    title: poll.title,
    description: poll.description,
    type: poll.type,
    pollStartTime: poll.pollStartTime,
    pollEndTime: poll.pollEndTime,
    maxScheduledDurationMins: poll.maxScheduledDurationMins,
    timeZone: poll.timeZone,
    pollDates: [...poll.pollDates],
    start: poll.start,
    end: poll.end,
    isScheduled: poll.isScheduled,
    createdAt: poll.createdAt,
    updatedAt: poll.updatedAt,
    editable: viewer !== undefined && poll.ownerId === viewer.id,
    user: poll.ownerId === null ? null : { id: poll.ownerId },
    pollResponses: poll.responses.map((response) => ({
      id: response.id,
      user: response.user,
      availabilities: response.availabilities.map((range) => ({ ...range })),
    })),
  })

  const responseOf = (poll: FakeLettuceMeetPoll, response: FakeLettuceMeetResponse) => ({
    id: response.id,
    user: response.user,
    availabilities: response.availabilities.map((range) => ({ ...range })),
    event: { id: poll.id },
  })

  const findResponse = (
    id: string,
  ):
    | { readonly poll: FakeLettuceMeetPoll; readonly response: FakeLettuceMeetResponse }
    | undefined => {
    for (const poll of polls.values()) {
      const response = poll.responses.find((item) => item.id === id)
      if (response !== undefined) return { poll, response }
    }
    return undefined
  }

  const ok = (data: unknown) => ({ status: 200 as const, body: { data } })
  const errors = (messages: readonly string[], status = 200) => ({
    status,
    body: { errors: messages.map((message) => ({ message })) },
  })

  const requireOwner = (
    viewer: FakeLettuceMeetUser | undefined,
    poll: FakeLettuceMeetPoll,
    message = "Not authorized",
  ) =>
    viewer === undefined
      ? errors(["Unauthenticated"])
      : poll.ownerId !== viewer.id
        ? errors([message])
        : undefined

  const handleOperation = (
    operationName: string,
    variables: unknown,
    viewer: FakeLettuceMeetUser | undefined,
  ):
    | { readonly status: number; readonly body: string | Record<string, unknown> }
    | { readonly status: 401; readonly body: string } => {
    const input = isRecord(variables) && isRecord(variables.input) ? variables.input : undefined
    switch (operationName) {
      case "LettuceMeetMe":
        return ok({
          currentUser:
            viewer === undefined ? null : { id: viewer.id, name: viewer.name, email: viewer.email },
        })
      case "LettuceMeetPolls": {
        if (viewer === undefined) return ok({ currentUser: null })
        const owned = [...polls.values()]
          .filter((poll) => poll.ownerId === viewer.id)
          .map((poll) => eventOf(poll, viewer))
        const responded = [...polls.values()]
          .filter((poll) =>
            poll.responses.some(
              (response) => response.user.__typename === "User" && response.user.id === viewer.id,
            ),
          )
          .map((poll) => eventOf(poll, viewer))
        return ok({
          currentUser: {
            id: viewer.id,
            events: owned,
            eventsRespondedTo: responded,
          },
        })
      }
      case "LettuceMeetWatch": {
        if (viewer === undefined) return ok({ currentUser: null })
        const owned = [...polls.values()]
          .filter((poll) => poll.ownerId === viewer.id)
          .map((poll) => eventOf(poll, viewer))
        return ok({ currentUser: { id: viewer.id, events: owned } })
      }
      case "LettuceMeetPoll": {
        const id = isRecord(variables) && typeof variables.id === "string" ? variables.id : ""
        const poll = polls.get(id)
        return ok({ event: poll === undefined ? null : eventOf(poll, viewer) })
      }
      case "LettuceMeetResponse": {
        const id = isRecord(variables) && typeof variables.id === "string" ? variables.id : ""
        const found = findResponse(id)
        if (found !== undefined) {
          return ok({
            node: {
              __typename: "PollResponse",
              id: found.response.id,
              user: found.response.user,
              availabilities: found.response.availabilities,
              event: eventOf(found.poll, viewer),
            },
          })
        }
        if (viewer !== undefined && id === viewer.id) return ok({ node: { __typename: "User" } })
        if (polls.has(id)) return ok({ node: { __typename: "Event" } })
        return ok({ node: null })
      }
      case "LettuceMeetCreatePoll": {
        if (viewer === undefined) return errors(["Unauthenticated"])
        if (input === undefined || typeof input.title !== "string") {
          return errors(["Variable input got invalid value."], 500)
        }
        if (
          typeof input.pollStartTime !== "string" ||
          typeof input.pollEndTime !== "string" ||
          !Array.isArray(input.pollDates)
        ) {
          return errors(["Variable input got invalid value."], 500)
        }
        const poll = addPoll({
          title: input.title,
          description: typeof input.description === "string" ? input.description : null,
          type: typeof input.pollType === "number" ? input.pollType : 0,
          pollStartTime: input.pollStartTime,
          pollEndTime: input.pollEndTime,
          maxScheduledDurationMins:
            typeof input.maxScheduledDurationMins === "number"
              ? input.maxScheduledDurationMins
              : null,
          timeZone: typeof input.timeZone === "string" ? input.timeZone : null,
          pollDates: input.pollDates.filter((date): date is string => typeof date === "string"),
          ownerId: viewer.id,
        })
        return ok({ createEvent: { event: eventOf(poll, viewer) } })
      }
      case "LettuceMeetUpdatePoll": {
        if (viewer === undefined) return errors(["Unauthenticated"])
        const id = input !== undefined && typeof input.id === "string" ? input.id : ""
        const poll = polls.get(id)
        if (poll === undefined) return errors([`Invalid ID: ${id}`])
        const denied = requireOwner(viewer, poll)
        if (denied !== undefined) return denied
        if (Array.isArray(input?.pollDates) && input.pollDates.length === 0) {
          return errors(["pollDates cannot be empty"])
        }
        if (input !== undefined) {
          if (typeof input.title === "string") poll.title = input.title
          if (input.description === null || typeof input.description === "string") {
            poll.description = input.description
          }
          if (typeof input.timeZone === "string") poll.timeZone = input.timeZone
          if (typeof input.pollStartTime === "string") poll.pollStartTime = input.pollStartTime
          if (typeof input.pollEndTime === "string") poll.pollEndTime = input.pollEndTime
          if (Array.isArray(input.pollDates)) {
            poll.pollDates = input.pollDates.filter(
              (date): date is string => typeof date === "string",
            )
          }
          if (typeof input.maxScheduledDurationMins === "number") {
            poll.maxScheduledDurationMins = input.maxScheduledDurationMins
          }
          if (input.maxScheduledDurationMins === null) poll.maxScheduledDurationMins = null
          poll.updatedAt = tick()
        }
        return ok({ updateEvent: { event: eventOf(poll, viewer) } })
      }
      case "LettuceMeetDeletePoll": {
        if (viewer === undefined) return errors(["Unauthenticated"])
        const id = input !== undefined && typeof input.id === "string" ? input.id : ""
        const poll = polls.get(id)
        if (poll === undefined) return errors([`Invalid ID: ${id}`])
        const denied = requireOwner(viewer, poll)
        if (denied !== undefined) return denied
        polls.delete(id)
        return ok({ deleteEvent: { message: "The poll was deleted." } })
      }
      case "LettuceMeetSchedulePoll": {
        if (viewer === undefined) return errors(["Unauthenticated"])
        const id = input !== undefined && typeof input.id === "string" ? input.id : ""
        const poll = polls.get(id)
        if (poll === undefined) return errors([`Invalid ID: ${id}`])
        const denied = requireOwner(viewer, poll)
        if (denied !== undefined) return denied
        if (input !== undefined) {
          poll.start = typeof input.start === "string" ? input.start : null
          poll.end = typeof input.end === "string" ? input.end : null
          poll.isScheduled = poll.start !== null && poll.end !== null
          poll.updatedAt = tick()
        }
        return ok({ scheduleEvent: { event: eventOf(poll, viewer) } })
      }
      case "LettuceMeetCreateResponse": {
        if (viewer === undefined) return errors(["Unauthenticated"])
        const eventId =
          input !== undefined && typeof input.eventId === "string" ? input.eventId : ""
        const poll = polls.get(eventId)
        if (poll === undefined) return errors([`Invalid ID: ${eventId}`])
        if (
          poll.responses.some(
            (response) => response.user.__typename === "User" && response.user.id === viewer.id,
          )
        ) {
          return errors(["Poll response exists with that email"])
        }
        if (!Array.isArray(input?.availabilities))
          return errors(["Variable input got invalid value."], 500)
        const response = addResponse(eventId, {
          user: { __typename: "User", id: viewer.id, name: viewer.name },
          availabilities: input.availabilities
            .filter(isRecord)
            .flatMap((range) =>
              typeof range.start === "string" && typeof range.end === "string"
                ? [{ start: range.start, end: range.end }]
                : [],
            ),
        })
        return ok({ createPollResponse: { pollResponse: responseOf(poll, response) } })
      }
      case "LettuceMeetUpdateResponse": {
        if (viewer === undefined) return errors(["Unauthenticated"])
        const id = input !== undefined && typeof input.id === "string" ? input.id : ""
        const found = findResponse(id)
        if (found === undefined) return errors([`Invalid ID: ${id}`])
        if (found.response.user.__typename !== "User" || found.response.user.id !== viewer.id) {
          return errors(["Not authorized"])
        }
        if (!Array.isArray(input?.availabilities))
          return errors(["Variable input got invalid value."], 500)
        found.response.availabilities = input.availabilities
          .filter(isRecord)
          .flatMap((range) =>
            typeof range.start === "string" && typeof range.end === "string"
              ? [{ start: range.start, end: range.end }]
              : [],
          )
        found.poll.updatedAt = tick()
        return ok({
          updatePollResponse: { pollResponse: responseOf(found.poll, found.response) },
        })
      }
      case "LettuceMeetDeleteResponse": {
        if (viewer === undefined) return errors(["Unauthenticated"])
        const id = input !== undefined && typeof input.id === "string" ? input.id : ""
        const found = findResponse(id)
        if (found === undefined) return errors([`Invalid ID: ${id}`])
        if (found.response.user.__typename !== "User" || found.response.user.id !== viewer.id) {
          return errors(["Not authorized"])
        }
        found.poll.responses = found.poll.responses.filter((response) => response.id !== id)
        found.poll.updatedAt = tick()
        return ok({
          deletePollResponse: { pollResponse: responseOf(found.poll, found.response) },
        })
      }
      default:
        return errors([`Unknown operation ${operationName}`])
    }
  }

  const sendJson = (
    response: ServerResponse,
    status: number,
    body: string | Record<string, unknown>,
    headers: Readonly<Record<string, string>> = {},
  ) => {
    const text = typeof body === "string" ? body : JSON.stringify(body)
    const contentType =
      headers["content-type"] ??
      (typeof body === "string" && body.trimStart().startsWith("<")
        ? "text/html; charset=utf-8"
        : "application/json; charset=utf-8")
    response.writeHead(status, { "content-type": contentType, ...headers })
    response.end(text)
  }

  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => {
      void (async () => {
        if (request.method !== "POST" || request.url !== "/graphql") {
          sendJson(response, 404, { error: "no route" })
          return
        }
        let payload: unknown
        try {
          payload = JSON.parse(Buffer.concat(chunks).toString("utf8"))
        } catch {
          sendJson(response, 400, { errors: [{ message: "not JSON" }] })
          return
        }
        const operationName =
          isRecord(payload) && typeof payload.operationName === "string"
            ? payload.operationName
            : ""
        const variables = isRecord(payload) ? payload.variables : undefined
        const authorization = request.headers.authorization
        const query = isRecord(payload) && typeof payload.query === "string" ? payload.query : ""
        calls.push({ operationName, variables, authorization, query })
        if (authorization !== undefined && authorization !== `Bearer ${token}`) {
          sendJson(
            response,
            401,
            "<!DOCTYPE html><html><body><pre>Unauthorized</pre></body></html>",
          )
          return
        }
        const viewer = authorization === `Bearer ${token}` ? owner : undefined
        const queued = failures.get(operationName)
        const failure = queued?.shift()
        if (failure !== undefined) {
          sendJson(response, failure.status, failure.body, failure.headers)
          return
        }
        try {
          const result = handleOperation(operationName, variables, viewer)
          sendJson(response, result.status, result.body)
        } catch (error) {
          sendJson(response, 500, {
            errors: [{ message: error instanceof Error ? error.message : String(error) }],
          })
        }
      })()
    })
  })

  return {
    token,
    owner,
    other: OTHER_USER,
    polls,
    calls,
    failNext,
    addPoll,
    addResponse,
    changeResponse,
    removeResponse,
    schedule,
    async listen(): Promise<string> {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      return origin
    },
    get url(): string {
      return origin
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

export type FakeLettuceMeet = ReturnType<typeof createFakeLettuceMeet>
