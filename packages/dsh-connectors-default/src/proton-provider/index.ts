import { createHash, randomUUID, X509Certificate } from "node:crypto"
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
import { basename, dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Context } from "@deepseek-ai/cordis"
import { resolveDshHome } from "@deepseek-ai/dsh-home-paths"
import { connectorHubOf } from "@loutres/dsh-connectors/service"
import {
  createDownload,
  DOWNLOAD_CONNECT_MS,
  DOWNLOAD_IDLE_MS,
  httpsOnly,
} from "../proton/host/bridge/download"
import type { NativeBridge, NativeStat } from "../proton/host/bridge/native"
import { BRIDGE_RELEASE } from "../proton/host/bridge/release"
import { createProtonRuntime } from "../proton/host/proton/runtime"
import { readHostEnvironment } from "../proton/host-environment"

export const name = "connector-proton-provider"

export const inject = ["connectorHub"]

const PROTO_PATH = fileURLToPath(
  new URL("../../rows/proton-provider/proto/bridge.proto", import.meta.url),
)

const later = (work: () => void, ms: number) => {
  const timer = setTimeout(work, ms)
  return () => clearTimeout(timer)
}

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

const native: NativeBridge = {
  hash: (name, data) => createHash(name).update(data).digest("hex"),
  newId: () => randomUUID(),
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

export function apply(ctx: Context): void {
  const hub = connectorHubOf(ctx)
  const runtime = createProtonRuntime({
    dataDirectory: join(resolveDshHome(), "bot-connector-proton"),
    release: BRIDGE_RELEASE,
    protoPath: PROTO_PATH,
    host: readHostEnvironment(),
    parentPid: process.pid,
    uid: process.getuid?.() ?? -1,
    platform: process.platform,
    arch: process.arch,
    download: createDownload({
      allowed: httpsOnly,
      later,
      connectMs: DOWNLOAD_CONNECT_MS,
      idleMs: DOWNLOAD_IDLE_MS,
    }),
    exists: (path) => native.exists(path),
    later,
    now: () => Date.now(),
    newId: () => randomUUID(),
    warn: (message) => ctx.logger.warn(message),
    native,
  })
  ctx.effect(() => hub.registerProvider(runtime.provider), "proton: provider")
  ctx.effect(() => {
    runtime.start()
    return () =>
      runtime.stop().catch((error: unknown) => {
        ctx.logger.warn(
          `connector-proton-provider: could not stop Proton Mail Bridge: ${error instanceof Error ? error.message : String(error)}`,
        )
      })
  }, "proton: bridge")
}
