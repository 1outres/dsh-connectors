import { describe, expect, it } from "vitest"
import {
  type CredentialHttpScheme,
  type CredentialRequest,
  type CredentialRequestBase,
  MAX_CREDENTIAL_QUERY_VALUES,
} from "../src/contract"
import { type CredentialFetch, createCredentialHttp } from "../src/host/accounts/credential-http"
import { SecretBytes } from "../src/shared/secret-bytes"

const encoder = new TextEncoder()

type RequestOver = Partial<Omit<CredentialRequestBase, "signal">> & {
  readonly signal?: AbortSignal
  readonly path?: string | null
  readonly segments?: readonly string[]
}

function requestOf(over: RequestOver = {}): CredentialRequest {
  const { path = "/api/documents", segments, ...rest } = over
  const base = {
    method: "GET" as const,
    maxResponseBytes: 1000,
    timeoutMs: 1000,
    signal: new AbortController().signal,
    ...rest,
  }
  if (segments !== undefined) return { ...base, segments }
  if (path === null) return base as CredentialRequest
  return { ...base, path }
}

function requestWithBoth() {
  return { ...requestOf(), path: "/api/documents", segments: ["api", "documents"] }
}

function requestWithoutPathOrSegments(): CredentialRequest {
  return {
    method: "GET",
    maxResponseBytes: 1000,
    timeoutMs: 1000,
    signal: new AbortController().signal,
  } as CredentialRequest
}

function senderFixture(
  options: {
    readonly server?: string
    readonly scheme?: CredentialHttpScheme
    readonly key?: string
    readonly respond?: (url: string, init: Parameters<CredentialFetch>[1]) => Promise<Response>
    readonly rejection?: Parameters<typeof createCredentialHttp>[0]["rejection"]
    readonly deadline?: (ms: number) => AbortSignal
  } = {},
) {
  const seen: { url: string; init: Parameters<CredentialFetch>[1] }[] = []
  const warnings: string[] = []
  const fetch: CredentialFetch = async (url, init) => {
    seen.push({ url, init })
    if (options.respond !== undefined) return options.respond(url, init)
    return new Response("ok", { status: 200, headers: { "Content-Type": "text/plain" } })
  }
  const sender = createCredentialHttp({
    server: options.server ?? "https://notes.test/wiki",
    scheme: options.scheme ?? {
      secret: "api-key",
      authorization: { kind: "bearer" },
      rejected: [401],
    },
    secret: SecretBytes.from(encoder.encode(options.key ?? "key-ann1")),
    fetch,
    deadline: options.deadline ?? (() => new AbortController().signal),
    rejection: options.rejection ?? { kind: "verify" },
    warn: (message) => warnings.push(message),
  })
  return { sender, seen, warnings }
}

describe("the credential HTTP sender", () => {
  it("sends the key in the header and reads a response below the server", async () => {
    const s = senderFixture()
    const answer = await s.sender.http.request(
      requestOf({ path: "/api/documents", query: { team: "t1" }, headers: { "X-Trace": "abc" } }),
    )
    expect(answer.status).toBe(200)
    expect(answer.truncated).toBe(false)
    expect(new TextDecoder().decode(answer.body)).toBe("ok")
    expect(answer.headers["content-type"]).toBe("text/plain")
    expect(s.seen[0]?.url).toBe("https://notes.test/wiki/api/documents?team=t1")
    expect(s.seen[0]?.init.method).toBe("GET")
    expect(s.seen[0]?.init.redirect).toBe("manual")
    expect(s.seen[0]?.init.headers).toEqual({
      authorization: "Bearer key-ann1",
      "x-trace": "abc",
    })
  })

  it("uses a header of its own for the key when the scheme says so", async () => {
    const s = senderFixture({
      scheme: {
        secret: "api-key",
        authorization: { kind: "header", name: "X-API-Key" },
        rejected: [],
      },
    })
    await s.sender.http.request(requestOf())
    expect(s.seen[0]?.init.headers).toEqual({ "x-api-key": "key-ann1" })
  })

  it("sends a JSON or bytes body with its content type", async () => {
    const s = senderFixture()
    await s.sender.http.request(
      requestOf({ method: "POST", body: { kind: "json", value: { a: 1 } } }),
    )
    expect(s.seen[0]?.init.headers["content-type"]).toBe("application/json")
    expect(new TextDecoder().decode(s.seen[0]?.init.body)).toBe('{"a":1}')
    await s.sender.http.request(
      requestOf({
        method: "PUT",
        body: { kind: "bytes", type: "text/plain", data: encoder.encode("hi") },
      }),
    )
    expect(s.seen[1]?.init.headers["content-type"]).toBe("text/plain")
    expect(new TextDecoder().decode(s.seen[1]?.init.body)).toBe("hi")
  })

  it("refuses a path that is not a plain path below the server", async () => {
    const s = senderFixture()
    const paths = ["relative", "/../other", "/a/../b", "/a//b", "/a?b", "/a#b", "/a\\b", "/a%5cb"]
    for (const path of paths) {
      await expect(s.sender.http.request(requestOf({ path })), path).rejects.toThrow(
        "not a plain path below the server",
      )
    }
    expect(s.seen).toEqual([])
  })

  it("keeps refusing an unsafe path at the server root", async () => {
    const s = senderFixture({ server: "https://notes.test" })
    const paths = ["relative", "/../other", "/a/../b", "/a//b", "/a\\b", "/a%5cb"]
    for (const path of paths) {
      await expect(s.sender.http.request(requestOf({ path })), path).rejects.toThrow(
        "not a plain path below the server",
      )
    }
    expect(s.seen).toEqual([])
  })

  it("sends repeated query values in order", async () => {
    const s = senderFixture()
    await s.sender.http.request(
      requestOf({
        query: { filter_properties: ["title", "Done"], team: "t1" },
      }),
    )
    expect(s.seen[0]?.url).toBe(
      "https://notes.test/wiki/api/documents?filter_properties=title&filter_properties=Done&team=t1",
    )
  })

  it("accepts a query list at its limit and refuses a longer or empty list", async () => {
    const s = senderFixture()
    const values = Array.from({ length: MAX_CREDENTIAL_QUERY_VALUES }, (_, index) => `v${index}`)
    await expect(
      s.sender.http.request(requestOf({ query: { filter_properties: values } })),
    ).resolves.toMatchObject({ status: 200 })
    await expect(
      s.sender.http.request(requestOf({ query: { filter_properties: [...values, "extra"] } })),
    ).rejects.toThrow(`at most ${MAX_CREDENTIAL_QUERY_VALUES}`)
    await expect(
      s.sender.http.request(requestOf({ query: { filter_properties: [] } })),
    ).rejects.toThrow("must not be an empty list")
  })

  it("refuses a query value that is not text or a list of text", async () => {
    const s = senderFixture()
    const cases: [unknown, string][] = [
      [1, "must be text or a list of text"],
      [[1, "title"], "must be text or a list of text"],
      [[true], "must be text or a list of text"],
      [{ title: "x" }, "must be text or a list of text"],
    ]
    for (const [value, problem] of cases) {
      await expect(
        s.sender.http.request(requestOf({ query: { filter_properties: value as never } })),
      ).rejects.toThrow(problem)
    }
    expect(s.seen).toEqual([])
  })

  it("builds a path from encoded segments below the server", async () => {
    const root = senderFixture({ server: "https://notes.test" })
    await root.sender.http.request(
      requestOf({
        segments: ["v1", "pages", "a/b", "properties", "\\?a"],
        query: { page_size: "10" },
      }),
    )
    expect(root.seen[0]?.url).toBe(
      "https://notes.test/v1/pages/a%2Fb/properties/%5C%3Fa?page_size=10",
    )
    const below = senderFixture()
    await below.sender.http.request(requestOf({ segments: ["api", "a/b"] }))
    expect(below.seen[0]?.url).toBe("https://notes.test/wiki/api/a%2Fb")
  })

  it("refuses segments that are not a list of safe text", async () => {
    const s = senderFixture({ server: "https://notes.test" })
    const cases: [unknown, string][] = [
      ["api/documents", "must be a list of text"],
      [["api", 7], "must be a list of text"],
      [[], "must not be empty"],
      [["api", ""], "must not be empty"],
      [[".", "api"], "must not be . or .."],
      [["api", ".."], "must not be . or .."],
    ]
    for (const [segments, problem] of cases) {
      await expect(
        s.sender.http.request(requestOf({ segments: segments as never })),
      ).rejects.toThrow(problem)
    }
    expect(s.seen).toEqual([])
  })

  it("accepts a backslash segment only below the server root", async () => {
    const root = senderFixture({ server: "https://notes.test" })
    await root.sender.http.request(requestOf({ segments: ["api", "a\\b"] }))
    expect(root.seen[0]?.url).toBe("https://notes.test/api/a%5Cb")
    const below = senderFixture({ server: "https://notes.test/wiki" })
    await expect(
      below.sender.http.request(requestOf({ segments: ["api", "a\\b"] })),
    ).rejects.toThrow("backslash")
    expect(below.seen).toEqual([])
  })

  it("requires exactly one of path and segments", async () => {
    const s = senderFixture()
    await expect(s.sender.http.request(requestWithBoth() as never)).rejects.toThrow(
      "exactly one of path and segments",
    )
    await expect(s.sender.http.request(requestWithoutPathOrSegments())).rejects.toThrow(
      "exactly one of path and segments",
    )
    expect(s.seen).toEqual([])
  })

  it("refuses headers it sets, invalid names and text that runs over a line", async () => {
    const s = senderFixture()
    const cases: [Record<string, string>, string][] = [
      [{ authorization: "x" }, "set by connector-hub"],
      [{ cookie: "x" }, "set by connector-hub"],
      [{ host: "x" }, "set by connector-hub"],
      [{ "X-Trace": "a\r\nb" }, "one line"],
      [{ "bad name": "x" }, "not a header name"],
    ]
    for (const [headers, problem] of cases) {
      await expect(
        s.sender.http.request(requestOf({ headers })),
        JSON.stringify(headers),
      ).rejects.toThrow(problem)
    }
    await expect(
      s.sender.http.request(
        requestOf({
          method: "POST",
          headers: { "Content-Type": "x" },
          body: { kind: "json", value: {} },
        }),
      ),
    ).rejects.toThrow("comes from the body")
    await expect(
      s.sender.http.request(
        requestOf({
          method: "POST",
          headers: { "x-a": "1", "X-A": "2" },
          body: { kind: "json", value: {} },
        }),
      ),
    ).rejects.toThrow("given twice")
    expect(s.seen).toEqual([])
  })

  it("refuses a GET with a body, a bad method and bad limits", async () => {
    const s = senderFixture()
    await expect(
      s.sender.http.request(requestOf({ body: { kind: "json", value: {} } })),
    ).rejects.toThrow("a GET request has no body")
    await expect(s.sender.http.request(requestOf({ method: "TRACE" as never }))).rejects.toThrow(
      "method",
    )
    await expect(s.sender.http.request(requestOf({ maxResponseBytes: 0 }))).rejects.toThrow(
      "maxResponseBytes",
    )
    await expect(s.sender.http.request(requestOf({ timeoutMs: 120_001 }))).rejects.toThrow(
      "timeoutMs",
    )
    await expect(s.sender.http.request(requestOf({ signal: undefined as never }))).rejects.toThrow(
      "AbortSignal",
    )
  })

  it("truncates a response that is larger than it was allowed", async () => {
    const s = senderFixture({
      respond: async () => new Response("a".repeat(100), { status: 200 }),
    })
    const answer = await s.sender.http.request(requestOf({ maxResponseBytes: 10 }))
    expect(answer.body.byteLength).toBe(10)
    expect(answer.truncated).toBe(true)
    expect(s.sender.http.request).toBeTypeOf("function")
    expect(s.sender.http.request).toBeDefined()
    expect(
      await senderFixture({
        respond: async () => new Response(null, { status: 204 }),
      }).sender.http.request(requestOf()),
    ).toEqual({ status: 204, headers: {}, body: new Uint8Array(0), truncated: false })
  })

  it("marks the connection as refused only while it is open and the status is listed", async () => {
    const refusals: number[] = []
    const s = senderFixture({
      rejection: {
        kind: "open",
        refuse: async (status) => {
          refusals.push(status)
        },
      },
      respond: async () => new Response("nope", { status: 401 }),
    })
    await s.sender.http.request(requestOf())
    expect(refusals).toEqual([401])
    const verify = senderFixture({ respond: async () => new Response("nope", { status: 401 }) })
    await verify.sender.http.request(requestOf())
    expect(verify.warnings).toEqual([])
    const ignored = senderFixture({
      scheme: { secret: "api-key", authorization: { kind: "bearer" }, rejected: [403] },
      rejection: {
        kind: "open",
        refuse: async (status) => {
          refusals.push(status)
        },
      },
      respond: async () => new Response("nope", { status: 401 }),
    })
    await ignored.sender.http.request(requestOf())
    expect(refusals).toEqual([401])
  })

  it("keeps a failure to save the refusal in the log and still answers", async () => {
    const s = senderFixture({
      rejection: {
        kind: "open",
        refuse: async () => {
          throw new Error("the disk is full")
        },
      },
      respond: async () => new Response("nope", { status: 401 }),
    })
    const answer = await s.sender.http.request(requestOf())
    expect(answer.status).toBe(401)
    expect(s.warnings).toEqual([
      "connector-hub: could not save that the key was refused: the disk is full",
    ])
  })

  it("releases the sender and wipes the key", async () => {
    const secret = SecretBytes.from(encoder.encode("key-ann1"))
    const sender = createCredentialHttp({
      server: "https://notes.test",
      scheme: { secret: "api-key", authorization: { kind: "bearer" }, rejected: [] },
      secret,
      fetch: async () => new Response("ok", { status: 200 }),
      deadline: () => new AbortController().signal,
      rejection: { kind: "verify" },
      warn: () => {},
    })
    await sender.http.request(requestOf({ path: "/api" }))
    sender.close()
    expect(secret.spent).toBe(true)
    await expect(sender.http.request(requestOf({ path: "/api" }))).rejects.toThrow(
      "this connection was released",
    )
  })

  it("stops a request when the timeout or its caller stops it", async () => {
    const controller = new AbortController()
    const timedOut = senderFixture({
      deadline: () => controller.signal,
      respond: async (_url, init) => {
        if (init.signal.aborted) throw new Error("stopped")
        return new Promise((_, reject) => {
          init.signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true })
        })
      },
    })
    const waiting = timedOut.sender.http.request(requestOf())
    controller.abort()
    await expect(waiting).rejects.toThrow("did not answer within 1000 ms")
    const caller = new AbortController()
    const stopped = senderFixture({
      respond: async (_url, init) => {
        if (init.signal.aborted) throw new Error("stopped")
        return new Promise((_, reject) => {
          init.signal.addEventListener("abort", () => reject(new Error("stopped")), { once: true })
        })
      },
    })
    const waitingCaller = stopped.sender.http.request(requestOf({ signal: caller.signal }))
    caller.abort()
    await expect(waitingCaller).rejects.toThrow("was stopped")
  })

  it("refuses a key that cannot be sent in a header", async () => {
    const s = senderFixture({ key: "key-ünï" })
    await expect(s.sender.http.request(requestOf())).rejects.toThrow(
      "the stored key cannot be sent in a header",
    )
  })

  it("refuses a fetch failure with the host name", async () => {
    const s = senderFixture({
      respond: async () => {
        throw new Error("network down")
      },
    })
    await expect(s.sender.http.request(requestOf())).rejects.toThrow(
      "the request to notes.test failed: network down",
    )
  })
})
