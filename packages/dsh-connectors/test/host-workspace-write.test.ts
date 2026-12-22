import { describe, expect, it } from "vitest"
import {
  type ConfinedArgv,
  createWorkspaceWriting,
  type SandboxExecutionPolicy,
  type WorkspaceProcess,
  type WorkspaceSpawnSpec,
  writeFileArgv,
} from "../src/host/workspace-write"

interface HarnessOptions {
  readonly mode?: SandboxExecutionPolicy["mode"]
  readonly shell?: "posix" | "windows"
  readonly sandbox?: boolean
  readonly processes?: boolean
  readonly confine?: (
    argv: readonly string[],
    policy: SandboxExecutionPolicy,
  ) => Promise<ConfinedArgv>
  readonly spawn?: (spec: WorkspaceSpawnSpec) => WorkspaceProcess
  readonly deadline?: (ms: number) => AbortSignal
}

function harness(options: HarnessOptions = {}) {
  const mode = options.mode ?? "workspace-write"
  const log: string[] = []
  const writes: Uint8Array[] = []
  let written: Promise<void> | undefined
  const defaultProcess = (spec: WorkspaceSpawnSpec): WorkspaceProcess => {
    log.push(`spawn ${spec.argv.join(" ")} in ${spec.cwd}`)
    return {
      stdin: {
        on: () => {},
        write: (data, callback) => {
          writes.push(data)
          callback?.(null)
          return true
        },
        end: (callback) => {
          callback?.()
          return true
        },
      },
      collected: { stderr: { readFrom: () => ({ text: "stderr" }) } },
      done: Promise.resolve({ exitCode: 0, signal: null }),
      terminate: () => {
        log.push("terminate")
      },
    }
  }
  const writing = createWorkspaceWriting({
    sandbox: () =>
      options.sandbox === false
        ? undefined
        : {
            async confine(argv, policy) {
              log.push(`confine ${argv.join(" ")} mode=${policy.mode}`)
              const result = await options.confine?.(argv, policy)
              return (
                result ?? {
                  argv: ["bwrap", ...argv],
                  denialSignatures: ["read-only file system"],
                  runnerFailureRules: [
                    {
                      fatalSignatures: ["bwrap:"],
                      informationalLines: ["bwrap: info"],
                    },
                  ],
                }
              )
            },
          },
    processes: () =>
      options.processes === false
        ? undefined
        : {
            spawn: (spec) => {
              if (options.spawn !== undefined) return options.spawn(spec)
              return defaultProcess(spec)
            },
          },
    shell: () => (options.shell === undefined ? "posix" : options.shell),
    policy: () => ({ mode, workspaceRoot: "/ws", additionalWritableRoots: ["/extra"] }),
    deadline: (ms) =>
      options.deadline === undefined ? new AbortController().signal : options.deadline(ms),
    canonicalPath: (path) => path,
    usableWorkdir: () => true,
  })
  return { writing, log, writes, written }
}

describe("the workspace file writer", () => {
  it("is available only with a sandbox, processes and a posix shell", () => {
    expect(harness().writing.available()).toBe(true)
    expect(harness({ sandbox: false }).writing.available()).toBe(false)
    expect(harness({ processes: false }).writing.available()).toBe(false)
    expect(harness({ shell: "windows" }).writing.available()).toBe(false)
  })

  it("writes through stdin and sh, with a confined argv outside full access", async () => {
    const h = harness()
    await h.writing.write({
      sessionId: "s1",
      cwd: "/ws",
      path: "/ws/a.txt",
      data: new Uint8Array([1, 2, 3]),
    })
    expect(h.log[0]).toBe(
      `confine ${writeFileArgv("/ws/a.txt", undefined).join(" ")} mode=workspace-write`,
    )
    expect(h.log[1]).toBe(
      `spawn bwrap sh -c ${writeFileArgv("/ws/a.txt", undefined)[2]} sh /ws/a.txt  in /ws`,
    )
    expect(h.writes).toEqual([new Uint8Array([1, 2, 3])])
  })

  it("does not confine under danger-full-access", async () => {
    const h = harness({ mode: "danger-full-access" })
    await h.writing.write({
      sessionId: "s1",
      cwd: "/ws",
      path: "/etc/a.txt",
      data: new Uint8Array([4]),
      mode: 0o600,
    })
    expect(h.log.some((line) => line.startsWith("confine"))).toBe(false)
    expect(h.log[0]).toBe(
      `spawn sh -c ${writeFileArgv("/etc/a.txt", 0o600)[2]} sh /etc/a.txt 600 in /ws`,
    )
  })

  it("refuses to write outside the sandbox roots before spawning", async () => {
    const h = harness()
    await expect(
      h.writing.write({
        sessionId: "s1",
        cwd: "/ws",
        path: "/etc/a.txt",
        data: new Uint8Array([1]),
      }),
    ).rejects.toThrow(
      "refusing to write /etc/a.txt: in workspace-write mode the sandbox keeps files only inside /ws, /extra, so the file would not be kept",
    )
    expect(h.log).toEqual([])
  })

  it("accepts a path under an additional writable root", async () => {
    const h = harness()
    await h.writing.write({
      sessionId: "s1",
      cwd: "/ws",
      path: "/extra/a.txt",
      data: new Uint8Array([1]),
    })
    expect(h.log[0]).toContain("confine")
  })

  it("reports a sandbox denial with its marker and a runner failure with its detail", async () => {
    const denied = harness({
      spawn: () => ({
        stdin: {
          on: () => {},
          write: (_d, cb) => {
            cb?.(null)
            return true
          },
          end: (cb) => {
            cb?.()
            return true
          },
        },
        collected: { stderr: { readFrom: () => ({ text: "Read-only file system" }) } },
        done: Promise.resolve({ exitCode: 1, signal: null }),
        terminate: () => {},
      }),
    })
    await expect(
      denied.writing.write({ sessionId: "s1", cwd: "/ws", path: "/ws/a", data: new Uint8Array() }),
    ).rejects.toThrow("[sandbox: file access denied under workspace-write mode]")
    const runner = harness({
      spawn: () => ({
        stdin: {
          on: () => {},
          write: (_d, cb) => {
            cb?.(null)
            return true
          },
          end: (cb) => {
            cb?.()
            return true
          },
        },
        collected: { stderr: { readFrom: () => ({ text: "bwrap: info\nbwrap: no permission" }) } },
        done: Promise.resolve({ exitCode: 1, signal: null }),
        terminate: () => {},
      }),
    })
    await expect(
      runner.writing.write({ sessionId: "s1", cwd: "/ws", path: "/ws/a", data: new Uint8Array() }),
    ).rejects.toThrow(
      "the sandbox is not available on this host, so /ws/a was not written: bwrap: no permission",
    )
  })

  it("reports a failed runner start and a missing input stream", async () => {
    const failedStart = harness({
      spawn: () => {
        throw Object.assign(new Error("spawn bwrap ENOENT"), {
          code: "ENOENT",
          syscall: "spawn bwrap",
          path: "bwrap",
        })
      },
    })
    await expect(
      failedStart.writing.write({
        sessionId: "s1",
        cwd: "/ws",
        path: "/ws/a",
        data: new Uint8Array(),
      }),
    ).rejects.toThrow("the sandbox is not available on this host")
    const noStdin = harness({
      spawn: () => ({
        stdin: undefined,
        collected: {},
        done: Promise.resolve({ exitCode: 0, signal: null }),
        terminate: () => {},
      }),
    })
    await expect(
      noStdin.writing.write({
        sessionId: "s1",
        cwd: "/ws",
        path: "/ws/a",
        data: new Uint8Array(),
      }),
    ).rejects.toThrow("the write of /ws/a got no input stream")
  })

  it("reports timeout and cancellation", async () => {
    const control = new AbortController()
    const timedOut = harness({
      deadline: () => {
        const deadline = new AbortController()
        deadline.abort()
        return deadline.signal
      },
      spawn: () => ({
        stdin: {
          on: () => {},
          write: (_d, cb) => {
            cb?.(null)
            return true
          },
          end: (cb) => {
            cb?.()
            return true
          },
        },
        collected: { stderr: { readFrom: () => ({ text: "" }) } },
        done: Promise.resolve({ exitCode: 1, signal: null }),
        terminate: () => {},
      }),
    })
    await expect(
      timedOut.writing.write({
        sessionId: "s1",
        cwd: "/ws",
        path: "/ws/a",
        data: new Uint8Array(),
      }),
    ).rejects.toThrow("writing /ws/a timed out")
    const cancelled = harness({
      deadline: () => AbortSignal.timeout(10_000),
      spawn: () => ({
        stdin: {
          on: () => {},
          write: (_d, cb) => {
            cb?.(null)
            return true
          },
          end: (cb) => {
            cb?.()
            return true
          },
        },
        collected: { stderr: { readFrom: () => ({ text: "" }) } },
        done: Promise.resolve({ exitCode: 0, signal: null }),
        terminate: () => {},
      }),
    })
    control.abort()
    await expect(
      cancelled.writing.write({
        sessionId: "s1",
        cwd: "/ws",
        path: "/ws/a",
        data: new Uint8Array(),
        signal: control.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" })
  })
})
