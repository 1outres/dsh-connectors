import { describe, expect, it } from "vitest"
import type {
  ConnectionProviderReadiness,
  ConnectorJson,
  ManagedAccountState,
  ManagedConnectionProvider,
  ManagedOpening,
  ManagedRemoval,
  ManagedSignInSession,
  ManagedSignInStep,
  ManagedSignInTurn,
} from "../src/contract"
import { createConnectionAccess } from "../src/host/accounts/access"
import { createOAuthClients } from "../src/host/accounts/clients"
import { createSignInCompletion } from "../src/host/accounts/complete-signin"
import {
  createCredentialRecords,
  createSecretValueRecords,
} from "../src/host/accounts/credential-records"
import { createConnectionForget } from "../src/host/accounts/forget"
import { createManagedSignIns } from "../src/host/accounts/managed-signin"
import { createManagedStatus } from "../src/host/accounts/managed-status"
import { createConnectionOpener } from "../src/host/accounts/open"
import { createConnectionProviders } from "../src/host/accounts/providers"
import { createConnectionRemovals } from "../src/host/accounts/removals"
import { createConnectionServices } from "../src/host/accounts/services"
import { createConnectionTokens } from "../src/host/accounts/tokens"
import { createConnectionVault } from "../src/host/accounts/vault"
import { SecretBytes } from "../src/shared/secret-bytes"
import { accountsStoreFixture, memoryCredentials, testClock } from "./support/accounts"
import { connector } from "./support/hub"

interface MailAccess {
  readonly mailbox: string
}

const SIGN_IN: Extract<ManagedSignInStep, { kind: "form" }> = {
  kind: "form",
  id: "signin",
  fields: [
    { key: "username", kind: "email", required: true },
    { key: "password", kind: "secret", required: true },
  ],
}
const VERIFY: ManagedSignInStep = {
  kind: "open-url",
  id: "verify",
  url: "https://verify.proton.test/?token=t1",
}
const CODE: ManagedSignInStep = {
  kind: "form",
  id: "code",
  fields: [{ key: "code", kind: "code", required: true }],
}

interface Gate {
  readonly reached: Promise<void>
  open(): void
}

function gate(): Gate & { wait(): Promise<void> } {
  let reach = () => {}
  let release = () => {}
  const reached = new Promise<void>((resolve) => {
    reach = resolve
  })
  const opened = new Promise<void>((resolve) => {
    release = resolve
  })
  return {
    reached,
    open: release,
    async wait() {
      reach()
      await opened
    },
  }
}

function fakeBridge(options: { readonly parallel?: boolean } = {}) {
  let readiness: ConnectionProviderReadiness = { state: "ready" }
  const accounts = new Map<string, ManagedAccountState>()
  const readinessListeners = new Set<() => void>()
  const accountListeners = new Set<(subject: string) => void>()
  const seen: SecretBytes[] = []
  const log: string[] = []
  let busy = 0
  let opening: ((subject: string) => ManagedOpening<MailAccess>) | undefined
  let removal: (() => Promise<ManagedRemoval>) | undefined
  let held = new Map<string, ReturnType<typeof gate>>()
  let first: unknown
  let doneAs: string | undefined
  let reference: ConnectorJson | undefined
  let ending: ((outcome: string) => Promise<void>) | undefined
  let beginGate: ReturnType<typeof gate> | undefined
  const session = (again: boolean): ManagedSignInSession => {
    let user = ""
    let ended = false
    return {
      first:
        (first as ManagedSignInStep | undefined) ??
        (again
          ? {
              ...SIGN_IN,
              fields: [
                { key: "username", kind: "email", required: true, value: "ann@proton.test" },
                { key: "password", kind: "secret", required: true },
              ],
            }
          : SIGN_IN),
      async submit(stepId, answer): Promise<ManagedSignInTurn> {
        log.push(
          `submit ${stepId} ${Object.keys(answer.text).join(",")}|${Object.keys(answer.secrets).join(",")}`,
        )
        seen.push(...Object.values(answer.secrets))
        const hold = held.get(stepId)
        if (hold !== undefined) {
          held.delete(stepId)
          await hold.wait()
        }
        if (stepId === "signin") {
          user = answer.text.username ?? ""
          if (user === "boom@proton.test") throw new Error("Bridge stopped")
          const password = answer.secrets.password?.spent
            ? undefined
            : await answer.secrets.password?.use((bytes) => new TextDecoder().decode(bytes))
          if (user === "free@proton.test") {
            return { kind: "failed", reason: { en: "Bridge needs a paid plan" } }
          }
          if (password !== "hunter2") {
            return { kind: "step", step: SIGN_IN, problem: { en: "Wrong password" } }
          }
          return { kind: "step", step: VERIFY }
        }
        if (stepId === "verify") return { kind: "step", step: CODE }
        const code = await answer.secrets.code?.use((bytes) => new TextDecoder().decode(bytes))
        if (code !== "123456") {
          return { kind: "step", step: CODE, problem: { en: "Wrong code" } }
        }
        const subject = doneAs ?? `user-${user.split("@")[0]}`
        accounts.set(subject, { kind: "active" })
        return {
          kind: "done",
          account: { subject, email: user, name: "Ann" },
          reference: reference ?? { bridgeUserId: `b-${subject}` },
        }
      },
      async end(outcome) {
        log.push(`end ${outcome}`)
        if (ended) log.push("ended twice")
        ended = true
        busy -= 1
        if (ending !== undefined) await ending(outcome)
      },
    }
  }
  const provider: ManagedConnectionProvider<MailAccess> = {
    kind: "managed",
    id: "proton",
    name: "Proton Mail",
    readiness: {
      read: () => readiness,
      subscribe(listener) {
        readinessListeners.add(listener)
        return () => readinessListeners.delete(listener)
      },
    },
    signIn: {
      async begin(request) {
        if (busy > 0 && options.parallel !== true) throw new Error("another account is signing in")
        busy += 1
        log.push(`begin${request.again === undefined ? "" : ` again ${request.again.subject}`}`)
        if (beginGate !== undefined) {
          const waiting = beginGate
          beginGate = undefined
          await waiting.wait()
        }
        return session(request.again !== undefined)
      },
    },
    accounts: {
      read: (subject) => accounts.get(subject) ?? { kind: "missing" },
      subscribe(listener) {
        accountListeners.add(listener)
        return () => accountListeners.delete(listener)
      },
    },
    async open(account) {
      log.push(`open ${account.subject} ${JSON.stringify(account.reference)}`)
      return (
        opening?.(account.subject) ?? {
          ok: true,
          access: { mailbox: `box-${account.subject}` },
          release: async () => {
            log.push(`release ${account.subject}`)
          },
        }
      )
    },
    async remove(account) {
      log.push(`remove ${account.subject}`)
      if (removal !== undefined) return removal()
      accounts.delete(account.subject)
      return { removed: true }
    },
  }
  return {
    provider,
    log,
    seen,
    accounts,
    ends: () => log.filter((line) => line.startsWith("end ")),
    setReadiness(next: ConnectionProviderReadiness) {
      readiness = next
      for (const listener of [...readinessListeners]) listener()
    },
    setAccount(subject: string, state: ManagedAccountState) {
      accounts.set(subject, state)
      for (const listener of [...accountListeners]) listener(subject)
    },
    answerOpen(next: ((subject: string) => ManagedOpening<MailAccess>) | undefined) {
      opening = next
    },
    answerRemove(next: (() => Promise<ManagedRemoval>) | undefined) {
      removal = next
    },
    hold(stepId: string): Gate {
      const created = gate()
      held = new Map([...held, [stepId, created]])
      return created
    },
    holdBegin(): Gate {
      beginGate = gate()
      return beginGate
    },
    firstStep(step: unknown) {
      first = step
    },
    finishAs(subject: string | undefined) {
      doneAs = subject
    },
    referenceOf(value: ConnectorJson | undefined) {
      reference = value
    },
    onEnd(work: ((outcome: string) => Promise<void>) | undefined) {
      ending = work
    },
  }
}

async function managedSetup(options: { readonly parallel?: boolean } = {}) {
  const fixture = await accountsStoreFixture()
  const clock = testClock()
  const credentials = memoryCredentials()
  const vault = createConnectionVault(credentials)
  const credentialRecords = createCredentialRecords(credentials)
  const secretRecords = createSecretValueRecords(credentials)
  const bridge = fakeBridge(options)
  const providers = createConnectionProviders()
  const connectors = [connector("pmail", { accounts: { kind: "managed", provider: "proton" } })]
  const services = createConnectionServices({ list: () => connectors }, providers)
  providers.register(bridge.provider)
  const clients = createOAuthClients({ store: fixture.store, vault, providers, warn: () => {} })
  const tokens = createConnectionTokens({
    store: fixture.store,
    vault,
    providers,
    client: (id) => clients.credentials(id),
    fetch: async () => {
      throw new Error("no OAuth here")
    },
    now: clock.now,
    deadline: (ms) => AbortSignal.timeout(ms),
  })
  const logs: string[] = []
  const warn = (message: string) => logs.push(message)
  const open = createConnectionAccess({
    providers,
    store: fixture.store,
    tokens,
    credentials: credentialRecords,
    secrets: secretRecords,
    fetch: async () => {
      throw new Error("no HTTP here")
    },
    deadline: (ms) => AbortSignal.timeout(ms),
    warn,
  })
  const opener = createConnectionOpener({
    store: fixture.store,
    open,
    deadline: (ms) => AbortSignal.timeout(ms),
  })
  let connectionIds = 0
  let attemptIds = 0
  const complete = createSignInCompletion({
    store: fixture.store,
    newConnectionId: () => `conn-${++connectionIds}`,
    now: clock.now,
  })
  const managed = createManagedSignIns({
    providers,
    services,
    store: fixture.store,
    complete,
    newAttemptId: () => `att-${++attemptIds}`,
    now: clock.now,
    later: clock.later,
    deadline: () => new AbortController().signal,
    warn,
  })
  const status = createManagedStatus({ providers, store: fixture.store, warn })
  const stopStatus = status.start()
  const removals = createConnectionRemovals({
    providers,
    store: fixture.store,
    readiness: status,
    deadline: () => new AbortController().signal,
    now: clock.now,
    warn,
  })
  const stopRemovals = removals.start()
  const forget = createConnectionForget({
    store: fixture.store,
    credentialRecords,
    secretRecords,
    tokens,
    vault,
  })
  const begin = (request: Record<string, unknown> = {}) =>
    managed.begin({ provider: "proton", services: ["pmail"], ...request })
  const signInAnn = async (attemptId: string) => {
    await managed.submit(attemptId, "signin", {
      values: { username: "ann@proton.test", password: "hunter2" },
    })
    await managed.submit(attemptId, "verify", { values: {} })
    return managed.submit(attemptId, "code", { values: { code: "123456" } })
  }
  const connect = async (request: Record<string, unknown> = {}) => {
    const begun = await begin(request)
    return signInAnn(begun.id)
  }
  return {
    ...fixture,
    clock,
    credentials,
    vault,
    credentialRecords,
    secretRecords,
    bridge,
    providers,
    connectors,
    services,
    clients,
    tokens,
    logs,
    warn,
    open,
    opener,
    complete,
    managed,
    status,
    stopStatus,
    removals,
    stopRemovals,
    forget,
    begin,
    signInAnn,
    connect,
    close: async () => {
      stopRemovals()
      stopStatus()
      managed.dispose()
      await fixture.close()
    },
  }
}

describe("managed sign-in", () => {
  it("walks the provider's steps, retries a wrong code, and keeps secrets out of every view", async () => {
    const s = await managedSetup()
    const begun = await s.begin({ label: "Work mail" })
    expect(begun.state).toEqual({ kind: "step", stepId: "signin" })
    expect(s.managed.detail(begun.id)).toMatchObject({ live: true, step: SIGN_IN })
    await expect(s.managed.submit(begun.id, "code", { values: { code: "1" } })).rejects.toThrow(
      "not the current one",
    )
    await expect(
      s.managed.submit(begun.id, "signin", {
        values: { username: "ann@proton.test", password: "hunter2", otp: "1" },
      }),
    ).rejects.toThrow('"otp" is not a field of this step')
    await expect(
      s.managed.submit(begun.id, "signin", { values: { username: "ann@proton.test" } }),
    ).rejects.toThrow('the field "password" is required')
    await expect(
      s.managed.submit(begun.id, "signin", {
        values: { username: "ann@proton.test", password: "x".repeat(1025) },
      }),
    ).rejects.toThrow("longer than 1024")
    await expect(
      s.managed.submit(begun.id, "signin", {
        values: { username: "ann@proton.test", password: "hunter2" },
        extra: true,
      }),
    ).rejects.toThrow('"extra" is not part of an answer')
    const wrong = await s.managed.submit(begun.id, "signin", {
      values: { username: "ann@proton.test", password: "nope" },
    })
    expect(wrong.state).toEqual({ kind: "step", stepId: "signin" })
    expect(s.managed.detail(begun.id)).toMatchObject({ problem: { en: "Wrong password" } })
    await s.managed.submit(begun.id, "signin", {
      values: { username: "ann@proton.test", password: "hunter2" },
    })
    expect(s.managed.detail(begun.id)).toMatchObject({ live: true, step: VERIFY })
    expect(s.managed.detail(begun.id)).not.toHaveProperty("problem")
    await s.managed.submit(begun.id, "verify", { values: {} })
    const retry = await s.managed.submit(begun.id, "code", { values: { code: "000000" } })
    expect(retry.state).toEqual({ kind: "step", stepId: "code" })
    expect(s.managed.detail(begun.id)).toMatchObject({ problem: { en: "Wrong code" } })
    const done = await s.managed.submit(begun.id, "code", { values: { code: "123456" } })
    expect(done.state).toMatchObject({ kind: "connected", connectionId: "conn-1" })
    expect(s.store.get("conn-1")).toMatchObject({
      provider: "proton",
      label: "Work mail",
      services: ["pmail"],
      account: { subject: "user-ann", email: "ann@proton.test", name: "Ann" },
      authority: { kind: "managed", reference: { bridgeUserId: "b-user-ann" } },
      status: "active",
    })
    expect(s.bridge.log).toContain("submit signin username|password")
    expect(s.bridge.seen.every((secret) => secret.spent)).toBe(true)
    const shown = JSON.stringify([s.managed.attempts(), s.managed.detail(begun.id), s.logs])
    for (const secret of ["hunter2", "123456", "nope"]) expect(shown).not.toContain(secret)
    expect(s.credentials.records.size).toBe(0)
    await s.close()
  })

  it("ends an attempt the provider refuses and lets the next one begin", async () => {
    const s = await managedSetup()
    const begun = await s.begin()
    const failed = await s.managed.submit(begun.id, "signin", {
      values: { username: "free@proton.test", password: "hunter2" },
    })
    expect(failed.state).toMatchObject({
      kind: "failed",
      reason: { en: "Bridge needs a paid plan" },
    })
    expect(s.managed.detail(begun.id)).toMatchObject({ live: false })
    expect(s.store.list()).toEqual([])
    await expect(s.begin()).resolves.toMatchObject({ state: { kind: "step" } })
    await s.close()
  })

  it("cancels at the provider on cancel and expiry", async () => {
    const s = await managedSetup()
    const first = await s.begin()
    await expect(s.begin()).rejects.toThrow("another account is signing in")
    const cancelled = await s.managed.cancel(first.id)
    expect(cancelled.state).toEqual({ kind: "cancelled", at: expect.any(Number) })
    await s.managed.cancel(first.id)
    expect(s.bridge.ends()).toEqual(["end stopped"])
    const second = await s.begin()
    s.clock.advance(10 * 60_000)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.managed.detail(second.id).attempt.state).toMatchObject({
      kind: "failed",
      reason: { en: "the sign-in expired", ja: "サインインの期限が切れました" },
    })
    expect(s.bridge.ends()).toEqual(["end stopped", "end stopped"])
    await expect(
      s.managed.submit(second.id, "signin", {
        values: { username: "ann@proton.test", password: "hunter2" },
      }),
    ).rejects.toThrow("not the current one")
    await s.close()
  })

  it("fails with a generic reason when the provider throws, and wipes the answer", async () => {
    const s = await managedSetup()
    const begun = await s.begin()
    const failed = await s.managed.submit(begun.id, "signin", {
      values: { username: "boom@proton.test", password: "hunter2" },
    })
    expect(failed.state).toMatchObject({
      kind: "failed",
      reason: { en: "Proton Mail stopped the sign-in with an error" },
    })
    expect(s.logs.some((line) => line.includes("Bridge stopped"))).toBe(true)
    expect(s.logs.some((line) => line.includes("hunter2"))).toBe(false)
    expect(s.bridge.seen.every((secret) => secret.spent)).toBe(true)
    await s.close()
  })

  it("signs the same account in again into its connection and keeps its services", async () => {
    const s = await managedSetup()
    await s.connect()
    s.bridge.setAccount("user-ann", { kind: "signed-out", reason: "the password changed" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.store.get("conn-1")?.status).toBe("needs-reauth")
    const again = await s.begin({ connectionId: "conn-1", services: undefined })
    expect(s.bridge.log).toContain("begin again user-ann")
    expect(s.managed.detail(again.id)).toMatchObject({
      live: true,
      step: {
        fields: [
          { key: "username", value: "ann@proton.test" },
          { key: "password", kind: "secret" },
        ],
      },
    })
    const done = await s.signInAnn(again.id)
    expect(done.state).toMatchObject({ kind: "connected", connectionId: "conn-1" })
    expect(s.store.list()).toHaveLength(1)
    expect(s.store.get("conn-1")).toMatchObject({ status: "active", services: ["pmail"] })
    await s.close()
  })

  it("refuses a provider that is not ready", async () => {
    const s = await managedSetup()
    s.bridge.setReadiness({ state: "preparing", step: "downloading Bridge" })
    await expect(s.begin()).rejects.toThrow("Proton Mail is not ready: it is being prepared")
    await s.close()
  })

  it("discards an account that is not the pinned connection and keeps the old record", async () => {
    const s = await managedSetup()
    await s.connect()
    s.bridge.setAccount("user-ann", { kind: "signed-out", reason: "logged out" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    s.bridge.finishAs("user-bob")
    const again = await s.begin({ connectionId: "conn-1", services: undefined })
    const end = await s.signInAnn(again.id)
    expect(end.state).toMatchObject({ kind: "failed" })
    expect(JSON.stringify(s.managed.detail(again.id).attempt.state)).toContain("you signed in as")
    expect(s.store.list()).toEqual([
      expect.objectContaining({ id: "conn-1", status: "needs-reauth" }),
    ])
    expect(s.bridge.ends()).toEqual(["end kept", "end discarded"])
    await s.close()
  })

  it("discards an account whose connection was removed during sign-in again", async () => {
    const s = await managedSetup()
    await s.connect()
    const again = await s.begin({ connectionId: "conn-1", services: undefined })
    await s.store.remove("conn-1")
    const end = await s.signInAnn(again.id)
    expect(end.state).toMatchObject({
      kind: "failed",
      reason: { en: "the connection was removed meanwhile" },
    })
    expect(s.store.list()).toEqual([])
    await s.close()
  })

  it("ends a session whose begin answers after it is disposed", async () => {
    const s = await managedSetup()
    const hold = s.bridge.holdBegin()
    const begun = s.begin()
    await hold.reached
    s.managed.dispose()
    hold.open()
    await expect(begun).rejects.toThrow("connector-hub is stopping")
    expect(s.bridge.ends()).toEqual(["end stopped"])
    await s.close()
  })

  it("does not cancel or expire while the account is being stored", async () => {
    const s = await managedSetup()
    const attempt = await s.begin()
    await s.managed.submit(attempt.id, "signin", {
      values: { username: "ann@proton.test", password: "hunter2" },
    })
    await s.managed.submit(attempt.id, "verify", { values: {} })
    const put = s.store.put
    let release = () => {}
    let reached = () => {}
    const stored = new Promise<void>((resolve) => {
      reached = resolve
    })
    s.store.put = async (record) => {
      reached()
      await new Promise<void>((resolve) => {
        release = resolve
      })
      return put(record)
    }
    const submitted = s.managed.submit(attempt.id, "code", { values: { code: "123456" } })
    await stored
    await s.managed.cancel(attempt.id)
    s.clock.advance(10 * 60_000)
    expect(s.bridge.ends()).toEqual([])
    release()
    const done = await submitted
    expect(done.state).toMatchObject({ kind: "connected" })
    expect(s.store.list()).toHaveLength(1)
    expect(s.bridge.ends()).toEqual(["end kept"])
    await s.close()
  })
})

describe("managed connection status", () => {
  it("follows the provider's account state only while the provider is ready", async () => {
    const s = await managedSetup()
    await s.connect()
    s.bridge.setAccount("user-ann", { kind: "failing", reason: "IMAP does not answer" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.store.get("conn-1")).toMatchObject({
      status: "error",
      statusReason: { en: "IMAP does not answer" },
    })
    s.bridge.setAccount("user-ann", { kind: "active" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.store.get("conn-1")?.status).toBe("active")
    s.bridge.setReadiness({ state: "preparing" })
    s.bridge.accounts.delete("user-ann")
    s.bridge.setAccount("other", { kind: "active" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.store.get("conn-1")?.status).toBe("active")
    s.bridge.setReadiness({ state: "ready" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.store.get("conn-1")).toMatchObject({
      status: "revoked",
      statusReason: { en: "Proton Mail no longer has this account" },
    })
    await s.close()
  })

  it("reconciles stored accounts when the provider is registered", async () => {
    const s = await managedSetup()
    await s.connect()
    s.stopStatus()
    s.bridge.accounts.set("user-ann", { kind: "signed-out", reason: "logged out" })
    expect(s.store.get("conn-1")?.status).toBe("active")
    s.status.start()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.store.get("conn-1")).toMatchObject({
      status: "needs-reauth",
      statusReason: { en: "logged out" },
    })
    await s.close()
  })
})

describe("managed connection access", () => {
  it("opens the provider's access, releases it, and refuses before opening when not active", async () => {
    const s = await managedSetup()
    await s.connect()
    const opened = await s.opener("conn-1")
    expect((opened.connection.access as MailAccess).mailbox).toBe("box-user-ann")
    await opened.release()
    expect(s.bridge.log).toContain('open user-ann {"bridgeUserId":"b-user-ann"}')
    expect(s.bridge.log).toContain("release user-ann")
    s.bridge.answerOpen(() => ({ ok: false, reason: "the account is syncing" }))
    await expect(s.opener("conn-1")).rejects.toThrow(
      "Proton Mail cannot use this account now: the account is syncing",
    )
    s.bridge.setAccount("user-ann", { kind: "signed-out", reason: "Bridge refused the login" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    await expect(s.opener("conn-1")).rejects.toThrow("must be signed in again")
    await s.close()
  })

  it("refuses a provider that is not ready without changing the stored status", async () => {
    const s = await managedSetup()
    await s.connect()
    s.bridge.setReadiness({
      state: "failed",
      code: "missing-pass",
      reason: "pass is not installed",
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.store.get("conn-1")?.status).toBe("active")
    await expect(s.opener("conn-1")).rejects.toThrow(
      "Proton Mail is not ready: pass is not installed",
    )
    await s.close()
  })
})

describe("managed disconnect and removal", () => {
  it("removes the account at the provider, then the connection", async () => {
    const s = await managedSetup()
    await s.connect()
    const record = s.store.get("conn-1")
    if (record === undefined) throw new Error("no record")
    const removal = await s.removals.remove(record, () => s.store.remove(record.id))
    expect(removal).toEqual({ revoked: true })
    expect(s.bridge.log).toContain("remove user-ann")
    expect(s.store.list()).toEqual([])
    expect(s.removals.views()).toEqual([])
    await s.close()
  })

  it("leaves a pending removal when the provider refuses, and retries when it is ready", async () => {
    const s = await managedSetup()
    await s.connect()
    const record = s.store.get("conn-1")
    if (record === undefined) throw new Error("no record")
    s.bridge.answerRemove(async () => ({ removed: false, reason: "syncing" }))
    const first = await s.removals.remove(record, () => s.store.remove(record.id))
    expect(first).toMatchObject({ revoked: false })
    expect(s.removals.views()).toHaveLength(1)
    expect(s.removals.views()[0]).toMatchObject({ connectionId: "conn-1", provider: "proton" })
    s.bridge.answerRemove(undefined)
    s.bridge.setReadiness({ state: "preparing" })
    s.bridge.setReadiness({ state: "ready" })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(s.removals.views()).toEqual([])
    await s.close()
  })

  it("drops a pending removal when the account is signed in again", async () => {
    const s = await managedSetup()
    await s.connect()
    const record = s.store.get("conn-1")
    if (record === undefined) throw new Error("no record")
    s.bridge.answerRemove(async () => ({ removed: false, reason: "syncing" }))
    await s.removals.remove(record, () => s.store.remove(record.id))
    expect(s.removals.views()).toHaveLength(1)
    await s.complete({
      provider: "proton",
      account: { kind: "verified", account: { subject: "user-ann", email: "ann@proton.test" } },
      authority: { kind: "managed", reference: { bridgeUserId: "b-user-ann" } },
      suggestedLabel: "ann@proton.test",
      services: () => ["pmail"],
    })
    expect(s.removals.views()).toEqual([])
    await s.close()
  })

  it("refuses to remove a non-managed account at the provider", async () => {
    const s = await managedSetup()
    await s.complete({
      provider: "notes",
      account: { kind: "named", name: "Work" },
      authority: { kind: "secret" },
      suggestedLabel: "Work",
      services: () => ["notes"],
    })
    const record = s.store.get("conn-1")
    if (record === undefined) throw new Error("no record")
    await expect(s.removals.remove(record, () => s.store.remove(record.id))).rejects.toThrow(
      "only accounts kept by their provider",
    )
    await s.close()
  })
})

describe("forgetting the connections of a provider", () => {
  it("removes every connection of the provider and its secrets", async () => {
    const s = await managedSetup()
    await s.connect()
    const record = await s.complete({
      provider: "notes",
      account: { kind: "verified", account: { subject: "u1" } },
      authority: { kind: "credential", server: "https://notes.test", parameters: {} },
      suggestedLabel: "Work",
      services: () => ["notes"],
    })
    await s.credentialRecords.write(record.id, {
      "api-key": SecretBytes.from(new TextEncoder().encode("key")),
    })
    await s.forget.provider("notes")
    expect(s.store.list().map((item) => item.provider)).toEqual(["proton"])
    expect(s.credentials.records.size).toBe(0)
    await s.close()
  })

  it("refuses a provider whose accounts live with it, before removing anything", async () => {
    const s = await managedSetup()
    await s.connect()
    await expect(s.forget.provider("proton")).rejects.toThrow(/lives with proton/)
    expect(s.store.get("conn-1")).toBeDefined()
    await s.close()
  })

  it("does nothing for a provider that has no connections", async () => {
    const s = await managedSetup()
    await s.forget.provider("nobody")
    expect(s.store.list()).toEqual([])
    await s.close()
  })
})
