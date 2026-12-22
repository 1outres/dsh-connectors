import { join } from "node:path"
import type { BridgeCalls } from "../bridge/api"
import type { NativeBridge } from "../bridge/native"

export async function exportCertificate(
  bridge: Pick<BridgeCalls, "exportTlsCertificates">,
  directory: string,
  name: string,
  native: Pick<NativeBridge, "mkdir" | "readTextFile" | "remove" | "validCertificatePem">,
): Promise<string> {
  const target = join(directory, name)
  await native.mkdir(target, { mode: 0o700 })
  try {
    await bridge.exportTlsCertificates(target)
    const pem = await native.readTextFile(join(target, "cert.pem"))
    if (pem === undefined || !native.validCertificatePem(pem)) {
      throw new Error("Proton Mail Bridge exported no usable certificate")
    }
    return pem
  } finally {
    await native.remove(target, { recursive: true, force: true })
  }
}
