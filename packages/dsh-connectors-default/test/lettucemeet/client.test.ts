import type {
  CredentialHttp,
  CredentialRequest,
  CredentialResponse,
} from "@loutres/dsh-connectors/contract"
import { afterEach, describe, expect, it } from "vitest"
import { createLettuceMeetApi, MAX_ANSWER_BYTES } from "../../src/lettucemeet/host/lettucemeet/api"
import { createLettuceMeetClient } from "../../src/lettucemeet/host/lettucemeet/client"
import {
  LettuceMeetError,
  type LettuceMeetFailure,
} from "../../src/lettucemeet/host/lettucemeet/failure"
import {
  createFakeLettuceMeet,
  type FakeLettuceMeet,
  OWNER_TOKEN,
} from "./support/fake-lettucemeet"

const opened: FakeLettuceMeet[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

function httpFor(url: string, token: string): CredentialHttp {
  return {
    async request(input: CredentialRequest): Promise<CredentialResponse> {
      const headers: Record<string, string> = {
        ...input.headers,
        authorization: `Bearer ${token}`,
      }
      let body: string | Uint8Array | undefined
      if (input.body !== undefined) {
        if (input.body.kind === "json") {
          body = JSON.stringify(input.body.value)
          headers["content-type"] = "application/json"
        } else {
          body = input.body.data
          headers["content-type"] = input.body.type
        }
      }
      const target =
        input.segments === undefined
          ? new URL(input.path === "" ? url : `${url}${input.path}`)
          : (() => {
              const resolved = new URL(url)
              const path = input.segments.map((segment) => encodeURIComponent(segment)).join("/")
              resolved.pathname = `${resolved.pathname.replace(/\/$/, "")}/${path}`
              return resolved
            })()
      for (const [key, value] of Object.entries(input.query ?? {})) {
        const values = typeof value === "string" ? [value] : value
        for (const item of values) target.searchParams.append(key, item)
      }
      const response = await fetch(target, {
        method: input.method,
        headers,
        ...(body === undefined ? {} : { body: body as BodyInit }),
        redirect: "manual",
        signal: AbortSignal.any([input.signal, AbortSignal.timeout(input.timeoutMs)]),
      })
      const buffer = new Uint8Array(await response.arrayBuffer())
      const truncated = buffer.byteLength > input.maxResponseBytes
      const responseHeaders: Record<string, string> = {}
      response.headers.forEach((value, name) => {
        responseHeaders[name.toLowerCase()] = value
      })
      return {
        status: response.status,
        headers: responseHeaders,
        body: truncated ? buffer.slice(0, input.maxResponseBytes) : buffer,
        truncated,
      }
    },
  }
}

async function clientFor(token = OWNER_TOKEN) {
  const fake = createFakeLettuceMeet()
  await fake.listen()
  opened.push(fake)
  const client = createLettuceMeetClient(createLettuceMeetApi(httpFor(fake.url, token)))
  return { fake, client }
}

const signal = () => new AbortController().signal

async function failureOf(run: () => Promise<unknown>): Promise<LettuceMeetFailure> {
  try {
    await run()
  } catch (error) {
    if (error instanceof LettuceMeetError) return error.failure
    throw error
  }
  throw new Error("the call should fail")
}

describe("the LettuceMeet client", () => {
  it("reads the user and polls, and never asks for respondent email addresses", async () => {
    const { fake, client } = await clientFor()
    const poll = fake.addPoll({
      title: "Team sync",
      pollDates: ["2026-01-12"],
      pollStartTime: "09:00:00.000Z",
      pollEndTime: "17:00:00.000Z",
    })
    fake.addResponse(poll.id, {
      user: {
        __typename: "User",
        id: fake.other.id,
        name: fake.other.name,
        email: fake.other.email,
      },
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    expect(await client.me(signal())).toMatchObject({
      id: "user-owner",
      name: "Alice",
      email: "alice@example.com",
    })
    const read = await client.poll(poll.id, signal())
    expect(read?.title).toBe("Team sync")
    expect(read?.pollResponses?.[0]?.user).toMatchObject({ name: "Bob" })
    expect(read?.pollResponses?.[0]?.user).not.toHaveProperty("email")
    expect((await client.polls(signal())).events).toHaveLength(1)
    expect(await client.watch(signal())).toHaveLength(1)
    const pollCall = fake.calls.find((call) => call.operationName === "LettuceMeetPoll")
    expect(pollCall?.query).not.toContain("email")
    expect(pollCall?.authorization).toBe(`Bearer ${OWNER_TOKEN}`)
    expect(await client.poll("missing", signal())).toBeNull()
  })

  it("reads one answer and treats another node kind as missing", async () => {
    const { fake, client } = await clientFor()
    const poll = fake.addPoll({ title: "Team sync" })
    const response = fake.addResponse(poll.id, {
      availabilities: [{ start: "2026-01-12T00:00:00.000Z", end: "2026-01-12T01:00:00.000Z" }],
    })
    const read = await client.response(response.id, signal())
    expect(read?.id).toBe(response.id)
    expect(read?.event.id).toBe(poll.id)
    expect(await client.response("user-owner", signal())).toBeNull()
    expect(await client.response(poll.id, signal())).toBeNull()
  })

  it("sends only the fields given to a mutation", async () => {
    const { fake, client } = await clientFor()
    const created = await client.createPoll(
      {
        title: "Team sync",
        pollType: 0,
        pollStartTime: "09:00:00Z",
        pollEndTime: "17:00:00Z",
        pollDates: ["2026-01-12"],
        maxScheduledDurationMins: 0,
        timeZone: "Asia/Tokyo",
      },
      signal(),
    )
    expect(fake.polls.get(created.id)).toMatchObject({
      title: "Team sync",
      timeZone: "Asia/Tokyo",
      pollStartTime: "09:00:00Z",
    })
    await client.updatePoll({ id: created.id, title: "New title" }, signal())
    const updated = fake.polls.get(created.id)
    expect(updated?.title).toBe("New title")
    const updateCall = fake.calls.find((call) => call.operationName === "LettuceMeetUpdatePoll")
    expect(updateCall?.variables).toEqual({ input: { id: created.id, title: "New title" } })
    await client.schedulePoll({ id: created.id, start: null, end: null }, signal())
    const scheduleCall = fake.calls.find((call) => call.operationName === "LettuceMeetSchedulePoll")
    expect(scheduleCall?.variables).toEqual({
      input: { id: created.id, start: null, end: null },
    })
    await client.deletePoll(created.id, signal())
    expect(fake.polls.get(created.id)).toBeUndefined()
  })

  it("maps a rejected token, GraphQL errors, busy servers and a broken shape", async () => {
    const { fake, client } = await clientFor()
    const wrong = await clientFor("wrong-token")
    expect(await failureOf(() => wrong.client.me(signal()))).toEqual({
      kind: "unauthenticated",
      status: 401,
    })
    fake.failNext("LettuceMeetMe", {
      status: 200,
      body: { errors: [{ message: "Unauthenticated" }] },
    })
    expect(await failureOf(() => client.me(signal()))).toEqual({
      kind: "unauthenticated",
      status: 200,
    })
    fake.failNext("LettuceMeetMe", {
      status: 500,
      body: { errors: [{ message: "Variable input got invalid value." }] },
    })
    expect(await failureOf(() => client.me(signal()))).toEqual({
      kind: "invalid",
      status: 500,
      messages: ["Variable input got invalid value."],
    })
    fake.failNext("LettuceMeetMe", {
      status: 500,
      body: { data: { currentUser: null } },
    })
    expect(await failureOf(() => client.me(signal()))).toEqual({ kind: "busy", status: 500 })
    fake.failNext("LettuceMeetMe", {
      status: 429,
      body: "<html>slow</html>",
      headers: { "retry-after": "7" },
    })
    expect(await failureOf(() => client.me(signal()))).toEqual({
      kind: "limited",
      status: 429,
      retryAfterSeconds: 7,
    })
    fake.failNext("LettuceMeetMe", {
      status: 503,
      body: "<html>busy</html>",
    })
    expect(await failureOf(() => client.me(signal()))).toEqual({
      kind: "limited",
      status: 503,
      retryAfterSeconds: undefined,
    })
    fake.failNext("LettuceMeetMe", { status: 200, body: "not json" })
    expect(await failureOf(() => client.me(signal()))).toMatchObject({ kind: "unexpected" })
    fake.failNext("LettuceMeetMe", {
      status: 200,
      body: { data: { currentUser: { id: "user-owner", name: "Alice" } } },
    })
    expect(await failureOf(() => client.me(signal()))).toMatchObject({
      kind: "unexpected",
      path: "LettuceMeetMe",
    })
  })

  it("refuses an answer that is larger than the limit", async () => {
    const client = createLettuceMeetClient(
      createLettuceMeetApi({
        async request() {
          return {
            status: 200,
            headers: {},
            body: new Uint8Array(),
            truncated: true,
          }
        },
      }),
    )
    expect(await failureOf(() => client.me(signal()))).toEqual({
      kind: "too-large",
      limit: MAX_ANSWER_BYTES,
    })
  })
})
