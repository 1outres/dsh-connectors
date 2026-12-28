import { describe, expect, it, vi } from "vitest"
import type {
  CapabilityScope,
  ConnectorEntryView,
  ProcessSpawn,
  ProcessSpec,
} from "../src/contract"
import { catalogSource } from "../src/host/catalog-source"
import type { ConsentStore } from "../src/host/consents"
import type { WorkspaceFileReader } from "../src/host/workspace-files"
import {
  createWorkspaceKind,
  type WorkspaceKindDeps,
  type WorkspaceTarget,
} from "../src/host/workspace-kind"
import type {
  HostSubprocess,
  HostSubprocessHandle,
  HostSubprocessSpawnSpec,
} from "../src/host/workspace-process"
import type {
  WorkspaceStdin,
  WorkspaceWriteRequest,
  WorkspaceWriting,
} from "../src/host/workspace-write"
import { addCatalogEntry, connector, emptyValues, hubFixture, tool } from "./support/hub"

const entryView = (id = "e1"): ConnectorEntryView => ({
  id,
  source: "catalog",
  connector: "mcp",
  scope: { kind: "global" },
})

function filesReader(log: string[]): WorkspaceFileReader {
  return {
    async resolve(path, options) {
      log.push(`resolve ${path} in ${options.cwd} signal=${options.signal !== undefined}`)
      return { path: path.startsWith("/") ? path : `${options.cwd}/${path}` }
    },
    async readBytes(target, signal, maxBytes) {
      log.push(
        `read ${(target as { path: string }).path} max=${maxBytes} signal=${signal !== undefined}`,
      )
      return new Uint8Array([1, 2, 3])
    },
    processPath(target) {
      return (target as { path: string }).path
    },
  }
}

function writing(log: string[], available = () => true): WorkspaceWriting {
  return {
    available,
    async write(request: WorkspaceWriteRequest) {
      log.push(
        `write ${request.path} from ${request.cwd} session=${request.sessionId} mode=${request.mode?.toString(8) ?? "kept"} signal=${request.signal !== undefined} bytes=${request.data.byteLength}`,
      )
    },
  }
}

function subprocess(log: HostSubprocessSpawnSpec[]): HostSubprocess {
  const handle = (_spec: HostSubprocessSpawnSpec): HostSubprocessHandle => {
    const writes: Uint8Array[] = []
    const stdin: WorkspaceStdin = {
      on: () => {},
      write: (data, callback) => {
        writes.push(data)
        callback?.(null)
        return true
      },
      end: (callback) => {
        callback?.()
        return true
      },
    }
    const stdoutChunks = [new TextEncoder().encode("hello")]
    return {
      stdin,
      stdout: (async function* () {
        for (const chunk of stdoutChunks) yield chunk
      })(),
      collected: {
        stderr: { readFrom: () => ({ text: "err" }) },
      },
      done: Promise.resolve({ exitCode: 0, signal: null }),
      terminate: () => {},
    }
  }
  return {
    spawn(spec) {
      log.push(spec)
      return handle(spec)
    },
  }
}

function workspaceSetup(
  options: {
    readonly writingAvailable?: () => boolean
    readonly targets?: WorkspaceTarget[]
    readonly workspaces?: ReadonlyMap<string, string>
    readonly sessions?: ReadonlyMap<
      string,
      { kind: "root" } | { kind: "subagent"; parent?: string }
    >
    readonly subprocess?: HostSubprocess
    readonly consents?: ConsentStore
    readonly hosts?: ReadonlyMap<string, string>
    readonly workspace?: (id: string) => WorkspaceTarget | undefined
  } = {},
) {
  const targets = [
    ...(options.targets ?? [
      { id: "w1", title: "Project", path: "/src/project" },
      { id: "w2", title: "Other", path: "/src/other" },
    ]),
  ]
  const workspaces = new Map(
    options.workspaces ?? [
      ["s1", "w1"],
      ["s2", "w2"],
    ],
  )
  const sessions =
    options.sessions ??
    new Map<string, { kind: "root" } | { kind: "subagent"; parent?: string }>([
      ["s1", { kind: "root" }],
      ["s2", { kind: "root" }],
      ["kid", { kind: "subagent", parent: "s1" }],
      ["grandkid", { kind: "subagent", parent: "kid" }],
      ["orphan", { kind: "subagent" }],
    ])
  const listeners = new Set<() => void>()
  const fileLog: string[] = []
  const writeLog: string[] = []
  const spawnLog: HostSubprocessSpawnSpec[] = []
  const writingAvailable = options.writingAvailable ?? (() => true)
  const consents = options.consents ?? hubFixture().runtime.consents
  const deps: WorkspaceKindDeps = {
    targets: () => targets,
    workspace: options.workspace ?? ((id) => targets.find((workspace) => workspace.id === id)),
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    sessionLink: (sessionId) => sessions.get(sessionId),
    workspaceOfSession: (sessionId) => workspaces.get(sessionId),
    readonlyFiles: () => filesReader(fileLog),
    writing: writing(fileLog, writingAvailable),
    consents,
    executionHostOf: (sessionId) => options.hosts?.get(sessionId),
    hash: (text) => `D(${text})`,
    subprocess: () => options.subprocess ?? subprocess(spawnLog),
    maxDepth: 8,
  }
  const kind = createWorkspaceKind(deps)
  return {
    kind,
    targets,
    workspaces,
    sessions,
    fileLog,
    writeLog,
    spawnLog,
    listeners,
    changed() {
      for (const listener of [...listeners]) listener()
    },
  }
}

const scope = (entryId = "e1", sessionId?: string): CapabilityScope => ({
  target: { kind: "workspace", id: "w1" },
  entry: entryView(entryId),
  signal: new AbortController().signal,
  lifetime: new AbortController().signal,
  ...(sessionId === undefined ? {} : { sessionId }),
})

describe("the Workspace target kind", () => {
  it("lists workspaces and maps root sessions and their subagents to the workspace", () => {
    const s = workspaceSetup()
    expect(s.kind.id).toBe("workspace")
    expect(s.kind.ownsScope).toBe(true)
    expect(s.kind.surface.kind).toBe("host")
    expect(s.kind.approval.kind).toBe("inline")
    expect(s.kind.list()).toEqual([
      { kind: "workspace", id: "w1", title: "Project" },
      { kind: "workspace", id: "w2", title: "Other" },
    ])
    if (s.kind.surface.kind !== "host") throw new Error("not host")
    const map = s.kind.surface.targetOfSession
    expect(map("s1")).toEqual({ kind: "target", target: { kind: "workspace", id: "w1" } })
    expect(map("kid")).toEqual({ kind: "target", target: { kind: "workspace", id: "w1" } })
    expect(map("grandkid")).toEqual({ kind: "target", target: { kind: "workspace", id: "w1" } })
    expect(map("s2")).toEqual({ kind: "target", target: { kind: "workspace", id: "w2" } })
    expect(map("orphan")).toEqual({ kind: "none" })
    expect(map("unknown")).toEqual({ kind: "none" })
    const loose = workspaceSetup({ sessions: new Map([["loose", { kind: "root" }]]) })
    if (loose.kind.surface.kind !== "host") throw new Error("not host")
    expect(loose.kind.surface.targetOfSession("loose")).toEqual({
      kind: "refused",
      reason: { en: "this session does not belong to a Workspace" },
    })
    let calls = 0
    const off = s.kind.subscribe(() => {
      calls += 1
    })
    s.changed()
    expect(calls).toBe(1)
    off()
  })

  it("has files.read and process and adds files.write only when writing is available", () => {
    const closed = workspaceSetup({ writingAvailable: () => false })
    expect(closed.kind.capabilities({ kind: "workspace", id: "w1" }).keys).toEqual([
      "files.read",
      "process",
    ])
    const open = workspaceSetup()
    expect(open.kind.capabilities({ kind: "workspace", id: "w1" }).keys).toEqual([
      "files.read",
      "process",
      "files.write",
    ])
  })

  it("answers capability keys without looking up the workspace", () => {
    let lookups = 0
    const workspaceTargets = [
      { id: "w1", title: "Project", path: "/src/project" },
      { id: "w2", title: "Other", path: "/src/other" },
    ]
    const s = workspaceSetup({
      targets: workspaceTargets,
      workspace: (id) => {
        lookups += 1
        return workspaceTargets.find((workspace) => workspace.id === id)
      },
    })
    expect(s.kind.capabilities({ kind: "workspace", id: "w1" }).keys).toEqual([
      "files.read",
      "process",
      "files.write",
    ])
    expect(lookups).toBe(0)
    const missing = s.kind.capabilities({ kind: "workspace", id: "missing" })
    expect(() => missing.open("files.read", scope())).toThrow(
      'the Workspace "missing" no longer exists',
    )
    expect(lookups).toBe(1)
  })

  it("refuses its capabilities for a session whose Agent runs its tools on an execution host", () => {
    const s = workspaceSetup({ hosts: new Map([["s1", "build"]]) })
    const capabilities = s.kind.capabilities({ kind: "workspace", id: "w1" })
    for (const key of ["files.read", "files.write", "process"] as const) {
      expect(() => capabilities.open(key, scope("e1", "s1"))).toThrow(
        `the session "s1" runs its tools on the execution host "build", so it cannot use the Workspace capability "${key}" on this machine`,
      )
    }
    expect(() => capabilities.open("files.read", scope("e1", "s2"))).not.toThrow()
    expect(() => capabilities.open("files.read", scope("e1"))).not.toThrow()
  })

  it("reads files through DSH's file system from the workspace root", async () => {
    const s = workspaceSetup()
    const files = s.kind
      .capabilities({ kind: "workspace", id: "w1" })
      .open("files.read", scope()) as {
      root: string
      readFile: (
        path: string,
        options: { maxBytes: number; signal?: AbortSignal },
      ) => Promise<Uint8Array>
    }
    expect(files.root).toBe("/src/project")
    const signal = new AbortController().signal
    await expect(files.readFile("a.txt", { maxBytes: 10, signal })).resolves.toEqual(
      new Uint8Array([1, 2, 3]),
    )
    await files.readFile("b.txt", { maxBytes: 5 })
    expect(s.fileLog).toEqual([
      "resolve a.txt in /src/project signal=true",
      "read /src/project/a.txt max=10 signal=true",
      "resolve b.txt in /src/project signal=false",
      "read /src/project/b.txt max=5 signal=false",
    ])
  })

  it("writes files only with a session and reports why without one", async () => {
    const s = workspaceSetup()
    const files = s.kind
      .capabilities({ kind: "workspace", id: "w1" })
      .open("files.write", scope("e1", undefined)) as {
      writeFile: (
        path: string,
        data: Uint8Array,
        options?: { mode?: number; signal?: AbortSignal },
      ) => Promise<void>
    }
    await expect(files.writeFile("a.txt", new Uint8Array([1]))).rejects.toThrow(
      "saving files needs the calling session, because the sandbox policy is per session",
    )
    const writable = s.kind
      .capabilities({ kind: "workspace", id: "w1" })
      .open("files.write", scope("e1", "s1")) as typeof files
    const signal = new AbortController().signal
    await writable.writeFile("parts/a.txt", new Uint8Array([4, 5]), { signal })
    await writable.writeFile("/abs/x.bin", new Uint8Array([6]))
    await writable.writeFile("y.bin", new Uint8Array([7]), { mode: 0o600 })
    expect(s.fileLog).toContain("resolve parts/a.txt in /src/project signal=true")
    expect(s.fileLog).toContain("resolve /abs/x.bin in /src/project signal=false")
  })

  it("records process consent per entry and digest and refuses to spawn without it", async () => {
    const fixture = hubFixture()
    const s = workspaceSetup({ consents: fixture.runtime.consents })
    const spec: ProcessSpec = {
      argv: ["node", "server.js"],
      cwd: "sub",
      env: { B: "2", A: "1" },
    }
    const process = s.kind
      .capabilities({ kind: "workspace", id: "w1" })
      .open("process", scope("e1")) as ProcessSpawn
    expect(process.location).toBe("host")
    const review = process.review(spec)
    expect(review).toMatchObject({ kind: "consent" })
    if (review.kind !== "consent") throw new Error("expected consent")
    const digest = review.digest
    const pending = fixture.hub.consents.pending()
    expect(pending).toEqual([
      {
        entryId: "e1",
        digest,
        argv: ["node", "server.js"],
        cwd: "/src/project/sub",
        envKeys: ["A", "B"],
      },
    ])
    expect(process.review(spec)).toMatchObject({ kind: "consent", digest })
    expect(fixture.hub.consents.pending()).toHaveLength(1)
    await expect(process.spawn(spec, new AbortController().signal)).rejects.toThrow(
      "the user has not allowed this process, so it did not run",
    )
    expect(s.spawnLog).toEqual([])
    await fixture.hub.consents.grant("e1", digest)
    expect(fixture.hub.consents.granted("e1", digest)).toBe(true)
    expect(fixture.hub.consents.pending()).toEqual([])
    expect(process.review(spec)).toEqual({ kind: "allowed" })
    const handle = (await process.spawn(spec, new AbortController().signal)) as {
      stdin: { write(data: Uint8Array): Promise<void>; end(): Promise<void> }
      stdout: AsyncIterable<Uint8Array>
      stderr(): string
      done: Promise<{ exitCode: number | null; signal: string | null }>
      terminate(): void
    }
    expect(s.spawnLog).toEqual([
      {
        argv: ["node", "server.js"],
        cwd: "/src/project/sub",
        env: { B: "2", A: "1" },
        stdio: { stdin: "pipe", stdout: "pipe", stderr: { maxBytes: 16_384 } },
        graceMs: 2000,
        signal: expect.any(AbortSignal),
      },
    ])
    await handle.stdin.write(new Uint8Array([1]))
    await handle.stdin.end()
    const chunks: Uint8Array[] = []
    for await (const chunk of handle.stdout) chunks.push(chunk)
    expect(chunks).toHaveLength(1)
    expect(handle.stderr()).toBe("err")
    expect(await handle.done).toEqual({ exitCode: 0, signal: null })
    handle.terminate()
  })

  it("asks for consent with the resolved working directory and its digest", async () => {
    const fixture = hubFixture()
    const s = workspaceSetup({ consents: fixture.runtime.consents })
    const process = s.kind
      .capabilities({ kind: "workspace", id: "w1" })
      .open("process", scope("e1")) as ProcessSpawn
    const review = process.review({ argv: ["echo"] })
    if (review.kind !== "consent") throw new Error("expected consent")
    expect(fixture.hub.consents.pending()).toEqual([
      {
        entryId: "e1",
        digest: review.digest,
        argv: ["echo"],
        cwd: "/src/project",
        envKeys: [],
      },
    ])
    expect(process.review({ argv: ["echo"], cwd: "/src/project" })).toEqual({
      kind: "consent",
      digest: review.digest,
      reason: expect.anything(),
    })
    const relative = process.review({ argv: ["echo"], cwd: "sub" })
    const absolute = process.review({ argv: ["echo"], cwd: "/src/project/sub" })
    if (relative.kind !== "consent" || absolute.kind !== "consent") {
      throw new Error("expected consent")
    }
    expect(relative.digest).toBe(absolute.digest)
    const other = s.kind
      .capabilities({ kind: "workspace", id: "w2" })
      .open("process", scope("e1")) as ProcessSpawn
    const otherReview = other.review({ argv: ["echo"] })
    if (otherReview.kind !== "consent") throw new Error("expected consent")
    expect(otherReview.digest).not.toBe(review.digest)
    s.targets.length = 0
    expect(() => process.review({ argv: ["echo"] })).toThrow("the Workspace no longer exists")
  })

  it("refuses a process directory outside the workspace and requires a grant per entry", async () => {
    const fixture = hubFixture()
    const s = workspaceSetup({ consents: fixture.runtime.consents })
    const processFor = (entryId: string) =>
      s.kind
        .capabilities({ kind: "workspace", id: "w1" })
        .open("process", scope(entryId)) as ProcessSpawn
    const inside: ProcessSpec = { argv: ["echo"], cwd: "/src/project/inner" }
    const reviewed = processFor("e1").review(inside)
    if (reviewed.kind !== "consent") throw new Error("expected consent")
    await fixture.hub.consents.grant("e1", reviewed.digest)
    await expect(
      processFor("e1").spawn(inside, new AbortController().signal),
    ).resolves.toBeDefined()
    const outside: ProcessSpec = { argv: ["echo"], cwd: "/etc" }
    const outsideReview = processFor("e1").review(outside)
    if (outsideReview.kind !== "consent") throw new Error("expected consent")
    await fixture.hub.consents.grant("e1", outsideReview.digest)
    await expect(processFor("e1").spawn(outside, new AbortController().signal)).rejects.toThrow(
      "refusing to run the process outside the Workspace directory /src/project: /etc",
    )
    await expect(processFor("e2").spawn(inside, new AbortController().signal)).rejects.toThrow(
      "the user has not allowed this process, so it did not run",
    )
  })

  it("revokes grants when the entry is removed or its input changes", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const definition = connector("mcp", {
      tools: [tool("run")],
    })
    fixture.hub.registerConnector(definition)
    const kindHandle = fixture.hub.registerTargetKind(
      workspaceSetup({ consents: fixture.runtime.consents }).kind,
    )
    const added = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind: kindHandle,
        bot1: undefined as never,
        bot2: undefined as never,
        wiki: definition,
        catalog: undefined as never,
      },
      "mcp",
      { kind: "global" },
      { initially: { workspace: true }, base: emptyValues() },
    )
    await fixture.hub.consents.grant(added.id, "d1")
    expect(fixture.hub.consents.granted(added.id, "d1")).toBe(true)
    const changed = await fixture.hub.entries.setInput(added.id, { connector: "mcp" })
    expect(changed.ok).toBe(true)
    expect(fixture.hub.consents.granted(added.id, "d1")).toBe(false)
    await fixture.hub.consents.grant(added.id, "d1")
    await fixture.hub.entries.remove(added.id)
    expect(fixture.hub.consents.granted(added.id, "d1")).toBe(false)
  })

  it("removes target-scoped entries when a workspace is deleted", async () => {
    const fixture = hubFixture()
    fixture.hub.registerSource(catalogSource)
    const definition = connector("mcp")
    fixture.hub.registerConnector(definition)
    const s = workspaceSetup({ consents: fixture.runtime.consents })
    const handle = fixture.hub.registerTargetKind(s.kind)
    const added = await addCatalogEntry(
      {
        hub: fixture.hub,
        fixture,
        kind: handle,
        bot1: undefined as never,
        bot2: undefined as never,
        wiki: definition,
        catalog: undefined as never,
      },
      "mcp",
      { kind: "target", target: { kind: "workspace", id: "w1" } },
      { base: emptyValues() },
    )
    await fixture.hub.consents.grant(added.id, "d1")
    s.targets.splice(0, 1)
    s.changed()
    await vi.waitFor(() => {
      expect(fixture.hub.entries.list()).toEqual([])
      expect(fixture.hub.targets().map((target) => target.id)).toEqual(["w2"])
      expect(fixture.hub.consents.granted(added.id, "d1")).toBe(false)
    })
  })
})
