import { isAbsolute, relative, resolve, sep } from "node:path"
import type {
  ProcessExit,
  ProcessHandle,
  ProcessReview,
  ProcessSpawn,
  ProcessSpec,
} from "../contract"
import { processSpecText } from "../shared/process"
import type { ConsentStore } from "./consents"
import type { WorkspaceStdin } from "./workspace-write"

export interface HostSubprocessHandle {
  readonly stdin: WorkspaceStdin | undefined
  readonly stdout: AsyncIterable<Uint8Array> | undefined
  readonly collected: {
    readonly stderr?: { readFrom(offset: number): { readonly text: string } }
  }
  readonly done: Promise<{ readonly exitCode: number | null; readonly signal: string | null }>
  terminate(): void
}

export interface HostSubprocessSpawnSpec {
  readonly argv: readonly string[]
  readonly cwd: string
  readonly env?: Readonly<Record<string, string>>
  readonly stdio: {
    readonly stdin: "pipe"
    readonly stdout: "pipe"
    readonly stderr: { readonly maxBytes: number }
  }
  readonly graceMs: number
  readonly signal: AbortSignal
}

export interface HostSubprocess {
  spawn(spec: HostSubprocessSpawnSpec): HostSubprocessHandle
}

export interface WorkspaceProcessDeps {
  readonly workspacePath: () => string | undefined
  readonly entryId: string
  readonly consents: ConsentStore
  readonly hash: (text: string) => string
  readonly subprocess: () => HostSubprocess | undefined
}

const STDERR_BYTES = 16 * 1024
const GRACE_MS = 2000

const insideRoot = (root: string, path: string): boolean => {
  const rest = relative(root, path)
  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest))
}

function write(stdin: WorkspaceStdin, data: Uint8Array): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    stdin.write(data, (error) => (error ? reject(error) : resolvePromise()))
  })
}

function close(stdin: WorkspaceStdin): Promise<void> {
  return new Promise((resolvePromise) => {
    stdin.end(() => resolvePromise())
  })
}

function resolveCwd(root: string | undefined, cwd: string | undefined): string {
  if (root === undefined) throw new Error("the Workspace no longer exists")
  if (cwd === undefined) return resolve(root)
  return isAbsolute(cwd) ? resolve(cwd) : resolve(root, cwd)
}

export function createWorkspaceProcess(deps: WorkspaceProcessDeps): ProcessSpawn {
  const review = (spec: ProcessSpec): ProcessReview => {
    const cwd = resolveCwd(deps.workspacePath(), spec.cwd)
    const digest = deps.hash(processSpecText({ ...spec, cwd }))
    if (deps.consents.granted(deps.entryId, digest)) return { kind: "allowed" }
    const envKeys = Object.keys(spec.env ?? {}).sort()
    deps.consents.request({
      entryId: deps.entryId,
      digest,
      argv: [...spec.argv],
      cwd,
      envKeys,
    })
    const command = spec.argv.join(" ")
    return {
      kind: "consent",
      digest,
      reason: {
        en: `the user must allow running "${command}" for this connector`,
        ja: `このコネクターで "${command}" を実行するには利用者の許可が必要です`,
      },
    }
  }
  return {
    location: "host",
    review,
    async spawn(spec, signal): Promise<ProcessHandle> {
      const root = deps.workspacePath()
      if (root === undefined) throw new Error("the Workspace no longer exists")
      const cwd = resolveCwd(root, spec.cwd)
      const digest = deps.hash(processSpecText({ ...spec, cwd }))
      if (!deps.consents.granted(deps.entryId, digest)) {
        throw new Error("the user has not allowed this process, so it did not run")
      }
      if (!insideRoot(resolve(root), cwd)) {
        throw new Error(
          `refusing to run the process outside the Workspace directory ${root}: ${spec.cwd ?? ""}`,
        )
      }
      const service = deps.subprocess()
      if (service === undefined) throw new Error("this host has no process service")
      const handle = service.spawn({
        argv: spec.argv,
        cwd,
        ...(spec.env === undefined ? {} : { env: spec.env }),
        stdio: { stdin: "pipe", stdout: "pipe", stderr: { maxBytes: STDERR_BYTES } },
        graceMs: GRACE_MS,
        signal,
      })
      const stdin = handle.stdin
      const stdout = handle.stdout
      if (stdin === undefined || stdout === undefined) {
        handle.terminate()
        throw new Error("the process service did not pipe the process's input and output")
      }
      stdin.on("error", () => {})
      return {
        stdin: {
          write: (data) => write(stdin, data),
          end: () => close(stdin),
        },
        stdout,
        stderr: () => handle.collected.stderr?.readFrom(0).text ?? "",
        done: handle.done.then(
          (outcome): ProcessExit => ({ exitCode: outcome.exitCode, signal: outcome.signal }),
        ),
        terminate: () => handle.terminate(),
      }
    },
  }
}
