import { isAbsolute, relative, sep } from "node:path"

export type WorkspaceShell = "posix" | "windows"

export interface RunnerFailureRule {
  readonly allowedExitCodes?: readonly number[]
  readonly fatalSignatures: readonly string[]
  readonly informationalLines?: readonly string[]
}

export interface ConfinedArgv {
  readonly argv: string[]
  readonly denialSignatures: readonly string[]
  readonly runnerFailureRules: readonly RunnerFailureRule[]
}

export type SandboxMode = "read-only" | "workspace-write" | "danger-full-access"

export interface SandboxExecutionPolicy {
  readonly mode: SandboxMode
  readonly workspaceRoot: string
  readonly additionalWritableRoots?: readonly string[]
}

export interface WorkspaceSandbox {
  confine(
    argv: readonly string[],
    policy: SandboxExecutionPolicy,
    signal?: AbortSignal,
  ): Promise<ConfinedArgv>
}

export interface WorkspaceStdin {
  on(event: "error", listener: (error: Error) => void): unknown
  write(data: Uint8Array, callback: (error?: Error | null) => void): unknown
  end(callback?: () => void): unknown
}

export interface WorkspaceProcess {
  readonly stdin: WorkspaceStdin | undefined
  readonly collected: {
    readonly stderr?: { readFrom(offset: number): { readonly text: string } }
  }
  readonly done: Promise<{ readonly exitCode: number | null; readonly signal: string | null }>
  terminate(): void
}

export interface WorkspaceSpawnSpec {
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

export interface WorkspaceProcesses {
  spawn(spec: WorkspaceSpawnSpec): WorkspaceProcess
}

export interface WorkspaceWriteRequest {
  readonly sessionId: string
  readonly cwd: string
  readonly path: string
  readonly data: Uint8Array
  readonly mode?: number
  readonly signal?: AbortSignal
}

export interface WorkspaceWriting {
  available(): boolean
  write(request: WorkspaceWriteRequest): Promise<void>
}

export interface WorkspaceWritingDeps {
  readonly sandbox: () => WorkspaceSandbox | undefined
  readonly processes: () => WorkspaceProcesses | undefined
  readonly shell: () => WorkspaceShell | undefined
  readonly policy: (sessionId: string) => SandboxExecutionPolicy
  readonly deadline: (ms: number) => AbortSignal
  readonly canonicalPath: (path: string) => string
  readonly usableWorkdir: (path: string) => boolean
}

export const WRITE_TIMEOUT_MS = 60_000
export const WRITE_GRACE_MS = 2000
export const WRITE_OUTPUT_BYTES = 4096

const WRITE_SCRIPT = [
  "set -eu",
  "target=$1 mode=$2",
  'dir=$(dirname -- "$target")',
  'mkdir -p -- "$dir"',
  'if [ -e "$target" ] || [ -L "$target" ]; then',
  '  if [ ! -f "$target" ]; then echo "cannot write $target: not a regular file" >&2; exit 1; fi',
  "fi",
  'tmp=$(mktemp -- "$dir/.dsh-connector.XXXXXX")',
  "trap 'rm -f -- \"$tmp\"' EXIT",
  'cat > "$tmp"',
  'if [ -n "$mode" ]; then',
  '  chmod "$mode" "$tmp"',
  'elif [ -e "$target" ]; then',
  '  chmod "$(stat -c %a -- "$target")" "$tmp"',
  "fi",
  'mv -f -- "$tmp" "$target"',
  "trap - EXIT",
].join("\n")

export function writeFileArgv(path: string, mode: number | undefined): string[] {
  return ["sh", "-c", WRITE_SCRIPT, "sh", path, mode === undefined ? "" : mode.toString(8)]
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const insideRoot = (root: string, path: string): boolean => {
  const rest = relative(root, path)
  return rest === "" || (rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest))
}

const outsideRoots = (
  request: WorkspaceWriteRequest,
  policy: SandboxExecutionPolicy,
  canonicalPath: (path: string) => string,
): Error | undefined => {
  const roots = [policy.workspaceRoot, ...(policy.additionalWritableRoots ?? [])].map(canonicalPath)
  const target = canonicalPath(request.path)
  if (roots.some((root) => insideRoot(root, target))) return undefined
  return new Error(
    `refusing to write ${request.path}: in ${policy.mode} mode the sandbox keeps files only inside ${roots.join(", ")}, so the file would not be kept`,
  )
}

function writeBytes(stdin: WorkspaceStdin, data: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    stdin.write(data, (error) => (error ? reject(error) : resolve()))
  })
}

function close(stdin: WorkspaceStdin): Promise<void> {
  return new Promise((resolve) => {
    stdin.end(() => resolve())
  })
}

function writeFailureOf(
  path: string,
  outcome: { readonly exitCode: number | null; readonly signal: string | null },
  stderr: string,
): Error {
  const status = outcome.signal !== null ? outcome.signal : `exit ${outcome.exitCode}`
  const detail = stderr.trim()
  return new Error(`writing ${path} failed (${status})${detail === "" ? "" : `: ${detail}`}`)
}

function isRunnerSpawnFailure(
  error: unknown,
  runnerProgram: string | undefined,
  workdir: string,
  usableWorkdir: (path: string) => boolean,
): boolean {
  if (runnerProgram === undefined || !usableWorkdir(workdir)) return false
  if (typeof error !== "object" || error === null) return false
  const { code, path, syscall } = error as { code?: unknown; path?: unknown; syscall?: unknown }
  if (code !== "EACCES" && code !== "ENOENT") return false
  if (typeof syscall !== "string") return false
  const exactSyscall = `spawn ${runnerProgram}`
  if (path === undefined) return syscall === exactSyscall
  if (typeof path !== "string" || path.length === 0 || path !== runnerProgram) return false
  return syscall === "spawn" || syscall === exactSyscall
}

function classifyRunnerFailure(
  exitCode: number | null,
  stderr: string,
  rules: readonly RunnerFailureRule[],
): { readonly detail: string } | undefined {
  if (exitCode === null || exitCode === 0) return undefined
  const lines = stderr.split(/\r?\n/)
  for (const rule of rules) {
    if (rule.allowedExitCodes !== undefined && !rule.allowedExitCodes.includes(exitCode)) continue
    const informationalLines = new Set(
      (rule.informationalLines ?? []).map((line) => line.toLowerCase()),
    )
    const fatalSignatures = rule.fatalSignatures
      .filter((signature) => signature.trim().length > 0)
      .map((signature) => signature.toLowerCase())
    for (const line of lines) {
      const lowered = line.toLowerCase()
      if (informationalLines.has(lowered)) continue
      if (fatalSignatures.some((signature) => lowered.includes(signature))) return { detail: line }
    }
  }
  return undefined
}

function matchesSignature(
  exitCode: number | null,
  stderr: string,
  signatures: readonly string[],
): boolean {
  if (exitCode === null || exitCode === 0) return false
  const lowered = stderr.toLowerCase()
  return signatures.some((signature) => lowered.includes(signature.toLowerCase()))
}

function sandboxDenialMarker(mode: SandboxMode): string {
  return `[sandbox: file access denied under ${mode} mode]`
}

export function createWorkspaceWriting(deps: WorkspaceWritingDeps): WorkspaceWriting {
  return {
    available() {
      return (
        deps.sandbox() !== undefined && deps.processes() !== undefined && deps.shell() === "posix"
      )
    },
    async write(request) {
      const sandbox = deps.sandbox()
      const processes = deps.processes()
      if (sandbox === undefined || processes === undefined) {
        throw new Error(
          `this DeepSeek Harness has no file sandbox, so ${request.path} was not written`,
        )
      }
      if (deps.shell() !== "posix") {
        throw new Error(`this host has no sh, so ${request.path} was not written`)
      }
      const policy = deps.policy(request.sessionId)
      const { mode } = policy
      const argv = writeFileArgv(request.path, request.mode)
      const deadline = deps.deadline(WRITE_TIMEOUT_MS)
      const signal =
        request.signal === undefined ? deadline : AbortSignal.any([deadline, request.signal])
      const stopped = (): Error | undefined => {
        request.signal?.throwIfAborted()
        return deadline.aborted ? new Error(`writing ${request.path} timed out`) : undefined
      }
      const runnerFailure = (
        error: unknown,
        confined: ConfinedArgv | undefined,
      ): Error | undefined =>
        confined !== undefined &&
        isRunnerSpawnFailure(error, confined.argv[0], request.cwd, deps.usableWorkdir)
          ? new Error(
              `the sandbox is not available on this host, so ${request.path} was not written: ${messageOf(error)}`,
            )
          : undefined
      let confined: ConfinedArgv | undefined
      if (mode !== "danger-full-access") {
        const outside = outsideRoots(request, policy, deps.canonicalPath)
        if (outside !== undefined) throw outside
        try {
          confined = await sandbox.confine(argv, { ...policy, mode }, signal)
        } catch (error) {
          const stop = stopped()
          if (stop !== undefined) throw stop
          throw new Error(
            `the sandbox could not start the write, so ${request.path} was not written: ${messageOf(error)}`,
          )
        }
      }
      let handle: WorkspaceProcess
      try {
        handle = processes.spawn({
          argv: confined?.argv ?? argv,
          cwd: request.cwd,
          stdio: {
            stdin: "pipe",
            stdout: "pipe",
            stderr: { maxBytes: WRITE_OUTPUT_BYTES },
          },
          graceMs: WRITE_GRACE_MS,
          signal,
        })
      } catch (error) {
        const stop = stopped()
        if (stop !== undefined) throw stop
        const unavailable = runnerFailure(error, confined)
        if (unavailable !== undefined) throw unavailable
        throw new Error(`writing ${request.path} could not start: ${messageOf(error)}`)
      }
      const stdin = handle.stdin
      if (stdin === undefined) {
        await handle.done.then(
          () => undefined,
          () => undefined,
        )
        handle.terminate()
        throw new Error(`the write of ${request.path} got no input stream`)
      }
      stdin.on("error", () => {})
      void writeBytes(stdin, request.data)
        .catch(() => {})
        .then(() => close(stdin))
      let outcome: { readonly exitCode: number | null; readonly signal: string | null }
      try {
        outcome = await handle.done
      } catch (error) {
        const stop = stopped()
        if (stop !== undefined) throw stop
        const unavailable = runnerFailure(error, confined)
        if (unavailable !== undefined) throw unavailable
        throw new Error(`writing ${request.path} failed: ${messageOf(error)}`)
      }
      request.signal?.throwIfAborted()
      if (outcome.exitCode === 0) return
      if (deadline.aborted) throw new Error(`writing ${request.path} timed out`)
      const stderr = handle.collected.stderr?.readFrom(0).text ?? ""
      if (confined !== undefined) {
        const runner = classifyRunnerFailure(outcome.exitCode, stderr, confined.runnerFailureRules)
        if (runner !== undefined) {
          throw new Error(
            `the sandbox is not available on this host, so ${request.path} was not written: ${runner.detail}`,
          )
        }
        if (matchesSignature(outcome.exitCode, stderr, confined.denialSignatures)) {
          throw new Error(sandboxDenialMarker(mode))
        }
      }
      throw writeFailureOf(request.path, outcome, stderr)
    },
  }
}
