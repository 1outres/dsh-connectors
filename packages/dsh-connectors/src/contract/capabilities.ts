import type { ConnectorText } from "./json"

export interface ReadFileOptions {
  readonly maxBytes: number
  readonly signal?: AbortSignal
}

export interface WriteFileOptions {
  readonly mode?: number
  readonly signal?: AbortSignal
}

export interface FilesRead {
  readonly root: string
  readFile(path: string, options: ReadFileOptions): Promise<Uint8Array>
}

export interface FilesWrite {
  readonly root: string
  writeFile(path: string, data: Uint8Array, options?: WriteFileOptions): Promise<void>
}

export interface ProcessSpec {
  readonly argv: readonly string[]
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
}

export type ProcessReview =
  | { readonly kind: "allowed" }
  | { readonly kind: "consent"; readonly digest: string; readonly reason: ConnectorText }

export interface ProcessExit {
  readonly exitCode: number | null
  readonly signal: string | null
}

export interface ProcessHandle {
  readonly stdin: {
    write(data: Uint8Array): Promise<void>
    end(): Promise<void>
  }
  readonly stdout: AsyncIterable<Uint8Array>
  stderr(): string
  readonly done: Promise<ProcessExit>
  terminate(): void
}

export interface ProcessSpawn {
  readonly location: "host" | "isolated"
  review(spec: ProcessSpec): ProcessReview
  spawn(spec: ProcessSpec, signal: AbortSignal): Promise<ProcessHandle>
}

export interface Capabilities {
  "files.read": FilesRead
  "files.write": FilesWrite
  process: ProcessSpawn
}

export type CapabilityKey = keyof Capabilities & string
