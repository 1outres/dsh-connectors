import { join } from "node:path"
import { extractEntry } from "./archive"
import type { Download } from "./download"
import type { NativeBridge } from "./native"
import { BRIDGE_ENTRY, type BridgeRelease } from "./release"
import { MAX_BINARY_BYTES, signedArchive } from "./signed-archive"

export interface BridgeInstallerDeps {
  readonly release: BridgeRelease
  readonly directory: string
  readonly download: Download
  readonly uid: number
  readonly native: Pick<
    NativeBridge,
    | "hash"
    | "newId"
    | "mkdir"
    | "lstat"
    | "chmod"
    | "readdir"
    | "readBytes"
    | "writeFile"
    | "rename"
    | "remove"
  >
}

export interface BridgeInstaller {
  install(progress: (step: string) => void, signal: AbortSignal): Promise<string>
  verify(path: string): Promise<void>
}

export class BridgeInstallError extends Error {
  override readonly name = "BridgeInstallError"
}

const TEMPORARY_PREFIX = ".bridge-"

export const bridgeBinaries = (directory: string) => join(directory, "bridge")

export async function privateDirectory(
  native: Pick<NativeBridge, "mkdir" | "lstat" | "chmod">,
  path: string,
  uid: number,
): Promise<void> {
  await native.mkdir(path, { recursive: true, mode: 0o700 })
  const before = await native.lstat(path)
  if (!before.isDirectory() || before.isSymbolicLink()) {
    throw new BridgeInstallError(`${path} is not a directory`)
  }
  if (before.uid !== uid) throw new BridgeInstallError(`${path} does not belong to this user`)
  await native.chmod(path, 0o700)
  const after = await native.lstat(path)
  if (after.uid !== uid || (after.mode & 0o077) !== 0) {
    throw new BridgeInstallError(`${path} is open to other users`)
  }
}

async function matches(
  native: Pick<NativeBridge, "lstat" | "readBytes" | "hash">,
  path: string,
  expected: string,
): Promise<boolean> {
  let stat: Awaited<ReturnType<typeof native.lstat>>
  try {
    stat = await native.lstat(path)
  } catch {
    return false
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BINARY_BYTES) return false
  return native.hash("sha256", await native.readBytes(path)) === expected
}

export function createBridgeInstaller(deps: BridgeInstallerDeps): BridgeInstaller {
  const { release, native } = deps
  const label = `Proton Mail Bridge ${release.version}`
  const root = bridgeBinaries(deps.directory)
  const versionDirectory = join(root, release.version)
  const binaryPath = join(versionDirectory, BRIDGE_ENTRY)

  const tidy = async () => {
    for (const name of await native.readdir(root)) {
      if (name !== release.version) {
        await native.remove(join(root, name), { recursive: true, force: true })
      }
    }
    for (const name of await native.readdir(versionDirectory)) {
      if (name.startsWith(TEMPORARY_PREFIX)) {
        await native.remove(join(versionDirectory, name), { recursive: true, force: true })
      }
    }
  }

  const place = async (binary: Uint8Array) => {
    const temporary = join(versionDirectory, `${TEMPORARY_PREFIX}${native.newId()}`)
    try {
      await native.writeFile(temporary, binary, { flag: "wx", mode: 0o700 })
      await native.chmod(temporary, 0o700)
      await native.rename(temporary, binaryPath)
    } catch (error) {
      await native.remove(temporary, { force: true })
      throw error
    }
  }

  return {
    async install(progress, signal) {
      progress(`Checking ${label}`)
      await privateDirectory(native, deps.directory, deps.uid)
      await privateDirectory(native, root, deps.uid)
      await privateDirectory(native, versionDirectory, deps.uid)
      await tidy()
      if (await matches(native, binaryPath, release.binarySha256)) {
        await native.chmod(binaryPath, 0o700)
        return binaryPath
      }
      const archive = await signedArchive(release, deps.download, signal, progress)
      if (native.hash("sha256", archive) !== release.archiveSha256) {
        throw new BridgeInstallError(
          `the downloaded ${label} does not match its pinned SHA-256, so it is not used`,
        )
      }
      progress(`Installing ${label}`)
      const binary = await extractEntry(archive, BRIDGE_ENTRY, MAX_BINARY_BYTES)
      if (native.hash("sha256", binary) !== release.binarySha256) {
        throw new BridgeInstallError(
          `the bridge in ${label} does not match its pinned SHA-256, so it is not used`,
        )
      }
      await place(binary)
      return binaryPath
    },
    async verify(path) {
      if (!(await matches(native, path, release.binarySha256))) {
        throw new BridgeInstallError("the installed bridge no longer matches its pinned SHA-256")
      }
    },
  }
}
