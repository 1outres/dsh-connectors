export interface NativeStat {
  isDirectory(): boolean
  isFile(): boolean
  isSymbolicLink(): boolean
  readonly uid: number
  readonly mode: number
  readonly size: number
  readonly dev: number
  readonly ino: number
}

export interface NativeBridge {
  hash(name: "sha256" | "sha512", data: Uint8Array | string): string
  newId(): string
  exists(path: string): Promise<boolean>
  executable(path: string): Promise<boolean>
  readTextFile(path: string): Promise<string | undefined>
  readBytes(path: string): Promise<Uint8Array>
  readlink(path: string): Promise<string | undefined>
  stat(path: string): Promise<NativeStat | undefined>
  lstat(path: string): Promise<NativeStat>
  mkdir(
    path: string,
    options?: { readonly recursive?: boolean; readonly mode?: number },
  ): Promise<void>
  chmod(path: string, mode: number): Promise<void>
  readdir(path: string): Promise<string[]>
  rename(from: string, to: string): Promise<void>
  remove(
    path: string,
    options?: { readonly recursive?: boolean; readonly force?: boolean },
  ): Promise<void>
  writeFile(
    path: string,
    data: Uint8Array,
    options?: { readonly flag?: string; readonly mode?: number },
  ): Promise<void>
  watch(path: string, listener: () => void): () => void
  validCertificatePem(pem: string): boolean
}
