import { createHash, X509Certificate } from "node:crypto"
import { constants as fsConstants, type Stats, watch } from "node:fs"
import {
  access,
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { basename, dirname } from "node:path"
import type { NativeBridge, NativeStat } from "../../src/proton/host/bridge/native"

const missing = (error: unknown) => (error as { code?: unknown } | null)?.code === "ENOENT"

const statOf = (info: Stats): NativeStat => ({
  isDirectory: () => info.isDirectory(),
  isFile: () => info.isFile(),
  isSymbolicLink: () => info.isSymbolicLink(),
  uid: info.uid,
  mode: info.mode,
  size: info.size,
  dev: info.dev,
  ino: info.ino,
})

export const testNative: NativeBridge = {
  hash: (name, data) => createHash(name).update(data).digest("hex"),
  newId: () => "test-id",
  exists: async (path) => {
    try {
      await access(path, fsConstants.F_OK)
      return true
    } catch {
      return false
    }
  },
  executable: async (path) => {
    try {
      await access(path, fsConstants.X_OK)
      return true
    } catch {
      return false
    }
  },
  readTextFile: async (path) => {
    try {
      return await readFile(path, "utf8")
    } catch (error) {
      if (missing(error)) return undefined
      throw error
    }
  },
  readBytes: async (path) => new Uint8Array(await readFile(path)),
  readlink: async (path) => {
    try {
      return await readlink(path)
    } catch (error) {
      if (missing(error)) return undefined
      throw error
    }
  },
  stat: async (path) => {
    try {
      return statOf(await stat(path))
    } catch (error) {
      if (missing(error)) return undefined
      throw error
    }
  },
  lstat: async (path) => statOf(await lstat(path)),
  mkdir: async (path, options) => {
    await mkdir(path, options)
  },
  chmod: async (path, mode) => {
    await chmod(path, mode)
  },
  readdir: (path) => readdir(path),
  rename: async (from, to) => {
    await rename(from, to)
  },
  remove: async (path, options) => {
    await rm(path, options)
  },
  writeFile: async (path, data, options) => {
    await writeFile(path, data, options)
  },
  watch: (path, listener) => {
    const target = basename(path)
    const watcher = watch(dirname(path), (_event, file) => {
      if (file === null || file === target) listener()
    })
    return () => watcher.close()
  },
  validCertificatePem: (pem) => {
    try {
      new X509Certificate(pem)
      return true
    } catch {
      return false
    }
  },
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path, fsConstants.F_OK)
    return true
  } catch {
    return false
  }
}
