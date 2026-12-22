import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { createDownload } from "../../src/proton/host/bridge/download"
import { LOADER } from "../../src/proton/host/bridge/host-check"
import { bridgeLayout } from "../../src/proton/host/bridge/layout"
import type { ProtonRuntime } from "../../src/proton/host/proton/runtime"
import { createProtonRuntime } from "../../src/proton/host/proton/runtime"
import { fakeBridgeProgram, PROTO_PATH } from "../fakes/fake-proton-bridge/index.js"
import { pathExists, testNative } from "../support/native"
import { until } from "./support/bridge"
import {
  type DownloadServer,
  downloadServer,
  loopbackHttp,
  publishBridge,
  testLater,
  testSigner,
} from "./support/distribution"
import { fakeKeychainTools } from "./support/tools"

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

let root: string | undefined
let server: DownloadServer | undefined
afterEach(async () => {
  await server?.close()
  if (root !== undefined) rmSync(root, { recursive: true, force: true })
  root = undefined
  server = undefined
})

async function realRuntime(): Promise<{ runtime: ProtonRuntime; dataDirectory: string }> {
  root = mkdtempSync(join(tmpdir(), "pbu-"))
  server = await downloadServer()
  const signer = await testSigner()
  const program = new TextEncoder().encode(fakeBridgeProgram({ version: "9.9.9" }))
  const { release } = await publishBridge(server, signer, program)
  const tools = fakeKeychainTools(join(root, "tools"))
  const dataDirectory = join(root, "data")
  const runtime = createProtonRuntime({
    native: testNative,
    dataDirectory,
    release,
    protoPath: PROTO_PATH,
    host: { path: tools.directory },
    parentPid: process.pid,
    uid: process.getuid?.() ?? 0,
    platform: "linux",
    arch: "x64",
    download: createDownload({
      allowed: loopbackHttp,
      later: testLater,
      connectMs: 5000,
      idleMs: 5000,
    }),
    exists: async (path) => path === LOADER || pathExists(path),
    later: testLater,
    now: Date.now,
    newId: () => `id-${Math.random().toString(36).slice(2)}`,
    warn: () => {},
    answerMs: 5000,
  })
  return { runtime, dataDirectory }
}

describe("the Proton Mail Bridge lifecycle", () => {
  it("waits until Bridge has stopped and its gpg-agent was stopped", async () => {
    const { runtime, dataDirectory } = await realRuntime()
    runtime.start()
    await until(() => runtime.provider.readiness.read().state === "ready", 1500)
    const layout = bridgeLayout(dataDirectory, {}, testNative)
    const { pid } = JSON.parse(readFileSync(join(layout.settings, "fake-admin.json"), "utf8")) as {
      pid: number
    }
    const calls = join(layout.gnupg, "gpgconf-calls")
    const kills = () =>
      existsSync(calls)
        ? readFileSync(calls, "utf8")
            .split("\n")
            .filter((line) => line === "--kill gpg-agent").length
        : 0
    const before = kills()
    await runtime.stop()
    expect(kills()).toBe(before + 1)
    expect(alive(pid)).toBe(false)
  }, 30_000)
})
