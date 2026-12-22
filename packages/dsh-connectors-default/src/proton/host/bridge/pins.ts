import { extractEntry } from "./archive"
import type { Download } from "./download"
import type { NativeBridge } from "./native"
import { BRIDGE_ENTRY } from "./release"
import { MAX_BINARY_BYTES, type PublishedRelease, signedArchive } from "./signed-archive"

export interface MeasuredRelease {
  readonly version: string
  readonly archive: string
  readonly archiveSha256: string
  readonly archiveSha512: string
  readonly binarySha256: string
  readonly binaryBytes: number
}

export async function measureRelease(
  release: PublishedRelease,
  download: Download,
  signal: AbortSignal,
  native: Pick<NativeBridge, "hash">,
): Promise<MeasuredRelease> {
  const archive = await signedArchive(release, download, signal, () => {})
  const binary = await extractEntry(archive, BRIDGE_ENTRY, MAX_BINARY_BYTES)
  return {
    version: release.version,
    archive: release.archive,
    archiveSha256: native.hash("sha256", archive),
    archiveSha512: native.hash("sha512", archive),
    binarySha256: native.hash("sha256", binary),
    binaryBytes: binary.length,
  }
}
