import type { FilesRead, FilesWrite, ReadFileOptions, WriteFileOptions } from "../contract"
import type { WorkspaceWriting } from "./workspace-write"

export interface WorkspaceFileReader {
  resolve(
    path: string,
    options: { readonly cwd: string; readonly signal?: AbortSignal },
  ): Promise<unknown>
  readBytes(target: unknown, signal: AbortSignal | undefined, maxBytes: number): Promise<Uint8Array>
  processPath(target: unknown): string
}

export interface WorkspaceFileAccess {
  reader(): WorkspaceFileReader | undefined
  writing(): WorkspaceWriting | undefined
}

export const NO_FILE_SYSTEM = "DSH's file system is not available, so the file cannot be read"
export const NO_FILE_SYSTEM_FOR_WRITE =
  "DSH's file system is not available, so the file cannot be saved"
export const NO_SESSION_FOR_WRITE =
  "saving files needs the calling session, because the sandbox policy is per session"

export function workspaceFilesRead(workspace: string, access: WorkspaceFileAccess): FilesRead {
  return {
    root: workspace,
    async readFile(path: string, options: ReadFileOptions): Promise<Uint8Array> {
      const reader = access.reader()
      if (reader === undefined) throw new Error(NO_FILE_SYSTEM)
      const target = await reader.resolve(path, {
        cwd: workspace,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      })
      return reader.readBytes(target, options.signal, options.maxBytes)
    },
  }
}

export function workspaceFilesWrite(
  workspace: string,
  sessionId: string | undefined,
  access: WorkspaceFileAccess,
): FilesWrite {
  return {
    root: workspace,
    async writeFile(path: string, data: Uint8Array, options: WriteFileOptions = {}): Promise<void> {
      if (sessionId === undefined) throw new Error(NO_SESSION_FOR_WRITE)
      const reader = access.reader()
      if (reader === undefined) throw new Error(NO_FILE_SYSTEM_FOR_WRITE)
      const writing: WorkspaceWriting | undefined = access.writing()
      if (writing === undefined) throw new Error(NO_FILE_SYSTEM_FOR_WRITE)
      const target = await reader.resolve(path, {
        cwd: workspace,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      })
      await writing.write({
        sessionId,
        cwd: workspace,
        path: reader.processPath(target),
        data,
        ...(options.mode === undefined ? {} : { mode: options.mode }),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      })
    },
  }
}
