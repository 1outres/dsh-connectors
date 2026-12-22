import type {
  ProcessExit,
  ProcessHandle,
  ProcessReview,
  ProcessSpawn,
  ProcessSpec,
} from "../../src/contract"
import type { McpOutgoingMessage } from "../../src/mcp/protocol"
import type { McpTransport } from "../../src/mcp/transport"
import type { McpServerTool } from "../../src/shared/mcp-tools"

export const deadline = (ms: number) => AbortSignal.timeout(ms)

export function fakeTransport(answer?: (message: McpOutgoingMessage) => unknown) {
  const sent: McpOutgoingMessage[] = []
  const queue: unknown[] = []
  let wake: (() => void) | undefined
  let failure: Error | undefined
  let ended = false

  const push = (message: unknown) => {
    queue.push(message)
    wake?.()
    wake = undefined
  }

  const end = (error?: Error) => {
    failure = error
    ended = true
    wake?.()
    wake = undefined
  }

  const received: AsyncIterable<unknown> = {
    async *[Symbol.asyncIterator]() {
      while (true) {
        if (queue.length > 0) {
          yield queue.shift()
          continue
        }
        if (ended) {
          if (failure !== undefined) throw failure
          return
        }
        await new Promise<void>((resolve) => {
          wake = resolve
        })
      }
    },
  }

  const transport: McpTransport = {
    async send(message) {
      sent.push(message)
      if (answer === undefined || !("method" in message)) return
      const id = "id" in message ? message.id : undefined
      if (id === undefined) return
      push({ jsonrpc: "2.0", id, ...(answer(message) as object) })
    },
    received,
    async close() {
      end()
    },
  }

  return { transport, sent, push, end }
}

export function fakeProcess() {
  const written: Uint8Array[] = []
  const queue: Uint8Array[] = []
  let wake: (() => void) | undefined
  let ended = false
  let exit: (value: ProcessExit) => void = () => {}
  const done = new Promise<ProcessExit>((resolve) => {
    exit = resolve
  })

  const push = (text: string) => {
    queue.push(new TextEncoder().encode(text))
    wake?.()
    wake = undefined
  }

  const end = (result: ProcessExit = { exitCode: 0, signal: null }) => {
    ended = true
    wake?.()
    wake = undefined
    exit(result)
  }

  const process: ProcessHandle = {
    stdin: {
      async write(data) {
        written.push(data)
      },
      async end() {},
    },
    stdout: {
      async *[Symbol.asyncIterator]() {
        while (true) {
          const chunk = queue.shift()
          if (chunk !== undefined) {
            yield chunk
            continue
          }
          if (ended) return
          await new Promise<void>((resolve) => {
            wake = resolve
          })
        }
      },
    },
    stderr: () => "",
    done,
    terminate: () => end(),
  }

  return { process, written, push, end }
}

export function fakeServerAnswers(message: McpOutgoingMessage) {
  if (!("method" in message)) return { error: { code: -32601, message: "no" } }
  switch (message.method) {
    case "initialize":
      return {
        result: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          serverInfo: { name: "fake", version: "1" },
        },
      }
    case "tools/list":
      return {
        result: {
          tools: [{ name: "read", description: "Read", inputSchema: { type: "object" } }],
        },
      }
    case "tools/call":
      return { result: { content: [{ type: "text", text: "done" }] } }
    default:
      return { error: { code: -32601, message: "no" } }
  }
}

export function fakeMcpProcess(
  tools: readonly McpServerTool[] = [
    { name: "read", description: "Read", inputSchema: { type: "object" } },
  ],
  result?: unknown,
) {
  const fake = fakeProcess()
  const decoder = new TextDecoder()
  let buffer = ""
  const answer = (message: McpOutgoingMessage) => {
    if (!("method" in message)) return undefined
    switch (message.method) {
      case "initialize":
        return {
          result: {
            protocolVersion: "2025-06-18",
            capabilities: {},
            serverInfo: { name: "fake", version: "1" },
          },
        }
      case "tools/list":
        return { result: { tools } }
      case "tools/call":
        if (result !== undefined) return { result }
        {
          const params = "params" in message ? message.params : undefined
          const called =
            typeof params === "object" && params !== null && "name" in params
              ? String((params as { readonly name?: unknown }).name)
              : ""
          return { result: { content: [{ type: "text", text: `called ${called}` }] } }
        }
      default:
        return { error: { code: -32601, message: "no" } }
    }
  }
  const handle: ProcessHandle = {
    ...fake.process,
    stdin: {
      async write(data) {
        await fake.process.stdin.write(data)
        buffer += decoder.decode(data)
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) {
          if (line === "") continue
          const message = JSON.parse(line) as McpOutgoingMessage
          if (!("method" in message) || !("id" in message)) continue
          const reply = answer(message)
          if (reply === undefined) continue
          fake.push(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, ...reply })}\n`)
        }
      },
      end: () => fake.process.stdin.end(),
    },
  }
  return { ...fake, process: handle }
}

function finishedProcess(stderr: string, exitCode: number): ProcessHandle {
  const empty: AsyncIterable<Uint8Array> = {
    async *[Symbol.asyncIterator]() {},
  }
  return {
    stdin: { async write() {}, async end() {} },
    stdout: empty,
    stderr: () => stderr,
    done: Promise.resolve({ exitCode, signal: null }),
    terminate: () => {},
  }
}

export interface FakeMcpProcessSpawn {
  readonly capability: ProcessSpawn
  readonly serverSpecs: ProcessSpec[]
  readonly setupSpecs: ProcessSpec[]
  readonly reviews: ProcessSpec[]
  readonly processes: {
    readonly handle: ProcessHandle
    readonly push: (text: string) => void
    readonly end: () => void
  }[]
}

export function fakeMcpProcessSpawn(
  options: {
    readonly location?: "host" | "isolated"
    readonly tools?: readonly McpServerTool[]
    readonly result?: unknown
    readonly setupExitCode?: number
    readonly setupStderr?: string
    readonly review?: ProcessReview
  } = {},
): FakeMcpProcessSpawn {
  const serverSpecs: ProcessSpec[] = []
  const setupSpecs: ProcessSpec[] = []
  const reviews: ProcessSpec[] = []
  const processes: {
    readonly handle: ProcessHandle
    readonly push: (text: string) => void
    readonly end: () => void
  }[] = []
  const capability: ProcessSpawn = {
    location: options.location ?? "host",
    review(spec) {
      reviews.push(spec)
      return options.review ?? { kind: "allowed" }
    },
    async spawn(spec) {
      if (spec.argv[0] === "bash") {
        setupSpecs.push(spec)
        return finishedProcess(options.setupStderr ?? "", options.setupExitCode ?? 0)
      }
      serverSpecs.push(spec)
      const fake = fakeMcpProcess(options.tools, options.result)
      processes.push({ handle: fake.process, push: fake.push, end: fake.end })
      return fake.process
    },
  }
  return { capability, serverSpecs, setupSpecs, reviews, processes }
}
