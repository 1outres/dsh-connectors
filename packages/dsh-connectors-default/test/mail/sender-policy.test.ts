import type {
  Inquiry,
  InquiryAnswer,
  InquiryOwner,
  InquiryOwnerHandle,
  InquiryRequest,
} from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { createSenderApi } from "../../src/mail/host/senders/api"
import type {
  HoldRecord,
  OutboxRecord,
  SenderPolicyRecord,
} from "../../src/mail/host/senders/domain"
import { createSenderLibrary } from "../../src/mail/host/senders/library"
import { createLock } from "../../src/mail/host/senders/lock"
import { createSenderStore, type SenderTable } from "../../src/mail/host/senders/store"
import {
  judgeSender,
  normalizeSenderAddress,
  normalizeSenderDomain,
} from "../../src/mail/shared/senders"
import type { EventWithSender, MailEventSource } from "../../src/mail/shared/source"

function memoryTable<V>(): SenderTable<V> {
  const values = new Map<string, V>()
  return {
    get: (key) => values.get(key),
    entries: () => values.entries(),
    put: async (key, value) => {
      values.set(key, value)
    },
    delete: async (key) => values.delete(key),
  }
}

class FakeInquiries {
  private next = 0
  readonly records = new Map<string, Inquiry>()
  private readonly owners = new Map<string, InquiryOwner>()
  private handle: InquiryOwnerHandle | undefined

  constructor(private readonly now: () => number) {}

  registerOwner(owner: InquiryOwner): InquiryOwnerHandle {
    this.owners.set(owner.id, owner)
    this.handle = {
      open: async (request: Omit<InquiryRequest, "owner">) => {
        if (
          [...this.records.values()].some(
            (inquiry) =>
              inquiry.owner === owner.id &&
              inquiry.key === request.key &&
              inquiry.status.state === "open",
          )
        ) {
          throw new Error("an open inquiry already has this key")
        }
        const now = this.now()
        const inquiry: Inquiry = {
          id: `inquiry-${++this.next}`,
          owner: owner.id,
          key: request.key,
          title: request.title,
          body: request.body,
          choices: request.choices,
          context: request.context,
          data: request.data,
          createdAt: now,
          updatedAt: now,
          expiresAt: now + request.ttlMs,
          status: { state: "open" },
        }
        this.records.set(inquiry.id, inquiry)
        return inquiry
      },
      update: async (key, change) => {
        const existing = [...this.records.values()].find(
          (inquiry) =>
            inquiry.owner === owner.id && inquiry.key === key && inquiry.status.state === "open",
        )
        if (existing === undefined) throw new Error("no open inquiry")
        const updated: Inquiry = {
          ...existing,
          body: change.body,
          data: change.data,
          updatedAt: this.now(),
        }
        this.records.set(updated.id, updated)
        return updated
      },
      withdraw: async (key) => {
        const existing = [...this.records.values()].find(
          (inquiry) =>
            inquiry.owner === owner.id && inquiry.key === key && inquiry.status.state === "open",
        )
        if (existing === undefined) throw new Error("no open inquiry for this key")
        this.records.set(existing.id, {
          ...existing,
          status: { state: "withdrawn", at: this.now() },
          updatedAt: this.now(),
        })
      },
      list: () => [...this.records.values()],
      dispose: () => {},
    }
    return this.handle
  }

  open(): readonly Inquiry[] {
    return [...this.records.values()].filter((inquiry) => inquiry.status.state === "open")
  }

  get(id: string): Inquiry | undefined {
    return this.records.get(id)
  }

  async answer(id: string, choice: string, origin = { surface: "web" }) {
    const inquiry = this.records.get(id)
    if (inquiry === undefined) return { ok: false as const, reason: "not-found" as const }
    if (inquiry.status.state !== "open") return { ok: false as const, reason: "closed" as const }
    const answer: InquiryAnswer = { choice, at: this.now(), origin }
    const answered: Inquiry = {
      ...inquiry,
      status: { state: "answered", answer },
      updatedAt: answer.at,
    }
    this.records.set(id, answered)
    const owner = this.owners.get(inquiry.owner)
    if (owner !== undefined) await owner.answered(answered, answer)
    return { ok: true as const, inquiry: answered }
  }

  subscribe() {
    return () => {}
  }
}

const SELF = { kind: "self" as const }
const EXTERNAL = (address: string, verified = true) => ({
  kind: "external" as const,
  address,
  verified,
})
const ANONYMOUS = { kind: "anonymous" as const }

function incoming(key: string, sender: EventWithSender["sender"], own = false): EventWithSender {
  return {
    key,
    kind: "mail.message.received",
    occurredAt: 1_000,
    summary: `Subject: ${key}`,
    ref: { message: key },
    ...(own ? { own: true } : {}),
    ...(sender === undefined ? {} : { sender }),
  }
}

function rawSource(events: () => readonly EventWithSender[]): MailEventSource<unknown> {
  return {
    kinds: [{ kind: "mail.message.received", label: { en: "New mail" } }],
    urgency: "batched",
    intervalMs: 60_000,
    async poll() {
      return { events: events(), cursor: { at: 1 } }
    },
  }
}

function world() {
  let now = 10_000
  const inquiries = new FakeInquiries(() => now)
  const policyTable = memoryTable<SenderPolicyRecord>()
  const holdTable = memoryTable<HoldRecord>()
  const outboxTable = memoryTable<OutboxRecord>()
  const store = createSenderStore({
    queue: { run: async (job) => job() },
    policies: policyTable,
    holds: holdTable,
    outbox: outboxTable,
    now: () => now,
  })
  const owner = inquiries.registerOwner({
    id: "senders",
    async answered(inquiry, answer) {
      await library.answered(inquiry, answer)
    },
    async expired(inquiry) {
      await library.expired(inquiry)
    },
  })
  const library = createSenderLibrary(
    {
      store,
      lock: createLock(),
      now: () => now,
      maxHeld: 2,
      connectorName: (id) => (id === "gmail" ? "Gmail" : undefined),
    },
    owner,
  )
  return {
    library,
    inquiries,
    store,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe("sender policy pure rules", () => {
  it("normalizes addresses and domains and rejects unsafe values", () => {
    expect(normalizeSenderAddress(" Ann@Example.COM ")).toBe("ann@example.com")
    expect(normalizeSenderAddress("bad")).toBeUndefined()
    expect(normalizeSenderAddress("a@b")).toBeUndefined()
    expect(normalizeSenderDomain("Example.COM")).toBe("example.com")
    expect(normalizeSenderDomain("Example.COM.")).toBeUndefined()
    expect(normalizeSenderDomain("*.example.com")).toBeUndefined()
  })

  it("judges self, rules, verification and unknown senders", () => {
    const policy = {
      unknown: "ask" as const,
      rules: [
        {
          match: { kind: "domain" as const, value: "*.friends.example" },
          verdict: "allow" as const,
          decidedAt: 1,
          origin: { surface: "web" },
        },
        {
          match: { kind: "address" as const, value: "spam@friends.example" },
          verdict: "deny" as const,
          decidedAt: 2,
          origin: { surface: "web" },
        },
      ],
    }
    expect(judgeSender(policy, SELF)).toEqual({ visible: true, basis: "self" })
    expect(judgeSender(policy, EXTERNAL("ann@mail.friends.example"))).toEqual({
      visible: true,
      basis: "rule",
    })
    expect(judgeSender(policy, EXTERNAL("spam@friends.example"))).toEqual({
      visible: false,
      reason: "denied",
      inquire: false,
    })
    expect(judgeSender(policy, EXTERNAL("ann@mail.friends.example", false))).toMatchObject({
      visible: false,
      reason: "unverified",
    })
    expect(judgeSender(policy, EXTERNAL("stranger@other.example"))).toMatchObject({
      visible: false,
      reason: "unknown",
      inquire: true,
    })
    expect(judgeSender(policy, ANONYMOUS)).toMatchObject({ visible: false, reason: "unverified" })
    expect(
      judgeSender({ unknown: "allow", rules: [] }, EXTERNAL("stranger@other.example")),
    ).toEqual({
      visible: true,
      basis: "unknown",
    })
    expect(judgeSender({ unknown: "deny", rules: [] }, EXTERNAL("stranger@other.example"))).toEqual(
      {
        visible: false,
        reason: "unknown",
        inquire: false,
      },
    )
  })
})

describe("the per-connection policy store and screens", () => {
  it("refuses reads and events for a connection without a policy", async () => {
    const { library } = world()
    expect(() => library.senders("conn-1").screen()).toThrow("no sender policy")
    const source = library.events(
      rawSource(() => []),
      "gmail",
    )
    await expect(
      source.poll(
        {
          connection: { info: { id: "conn-1" } as never, access: undefined },
          signal: new AbortController().signal,
          settings: {},
        },
        undefined,
      ),
    ).rejects.toThrow("no sender policy")
  })

  it("gives a new connection an ask policy and lists the hidden senders", async () => {
    const { library } = world()
    await library.sync(["conn-1"])
    expect(library.policy("conn-1")).toEqual({ unknown: "ask", rules: [] })
    const access = library.senders("conn-1")
    const screen = access.screen()
    expect(screen.admits(EXTERNAL("ann@example.com", true))).toBe(false)
    expect(screen.admits(EXTERNAL("bob@example.com", false))).toBe(false)
    expect(screen.admits(SELF)).toBe(true)
    expect(screen.note()).toContain("2 messages hidden by the sender policy")
    expect(() => access.require(EXTERNAL("ann@example.com"), "message 1")).toThrow(
      "message 1 is hidden by the sender policy of this account",
    )
  })

  it("admits and refuses senders by unknown, address and domain rules", async () => {
    const { library } = world()
    await library.sync(["conn-1"])
    await library.putRules(
      "conn-1",
      [
        { match: { kind: "domain", value: "*.friends.example" }, verdict: "allow" },
        { match: { kind: "address", value: "spam@friends.example" }, verdict: "deny" },
      ],
      { surface: "web" },
    )
    const access = library.senders("conn-1")
    expect(access.screen().admits(EXTERNAL("fred@mail.friends.example"))).toBe(true)
    expect(access.screen().admits(EXTERNAL("spam@friends.example"))).toBe(false)
    expect(access.screen().admits(EXTERNAL("fred@mail.friends.example", false))).toBe(false)
    const refused = access.screen()
    refused.admits(EXTERNAL("stranger@else.example"))
    expect(refused.note()).toContain("1 from senders not allowed yet")
    await library.setUnknown("conn-1", "allow")
    expect(library.policy("conn-1")?.unknown).toBe("allow")
    expect(library.senders("conn-1").screen().admits(EXTERNAL("stranger@else.example"))).toBe(true)
    await library.removeRule("conn-1", { kind: "address", value: "spam@friends.example" })
    expect(library.policy("conn-1")?.rules.map((rule) => rule.match.value)).toEqual([
      "*.friends.example",
    ])
  })

  it("copies a policy to another connection", async () => {
    const { library } = world()
    await library.sync(["a", "b"])
    await library.putRules(
      "a",
      [{ match: { kind: "address", value: "ann@example.com" }, verdict: "allow" }],
      { surface: "web" },
    )
    await library.copy("a", "b")
    expect(library.senders("b").screen().admits(EXTERNAL("ann@example.com"))).toBe(true)
    await expect(library.copy("a", "a")).rejects.toThrow("copy to another account")
  })
})

describe("importing a sender policy", () => {
  it("stores a full policy once without inquiries", async () => {
    const { library, inquiries } = world()
    const policy = {
      unknown: "ask" as const,
      rules: [
        {
          match: { kind: "address" as const, value: "Ann@Example.COM" },
          verdict: "allow" as const,
          decidedAt: 1_234,
          origin: { surface: "channel", who: "owner-1", place: "Discord" },
        },
        {
          match: { kind: "domain" as const, value: "*.friends.example" },
          verdict: "deny" as const,
          decidedAt: 2_345,
          origin: { surface: "web" },
        },
      ],
    }
    await library.importPolicy("conn-1", policy)
    const stored = {
      unknown: "ask",
      rules: [
        {
          match: { kind: "address", value: "ann@example.com" },
          verdict: "allow",
          decidedAt: 1_234,
          origin: { surface: "channel", who: "owner-1", place: "Discord" },
        },
        {
          match: { kind: "domain", value: "*.friends.example" },
          verdict: "deny",
          decidedAt: 2_345,
          origin: { surface: "web" },
        },
      ],
    }
    expect(library.policy("conn-1")).toEqual(stored)
    expect(inquiries.open()).toEqual([])
    await library.sync(["conn-1"])
    expect(library.policy("conn-1")).toEqual(stored)
    await expect(library.importPolicy("conn-1", policy)).rejects.toThrow(
      'account "conn-1" already has a sender policy',
    )
    expect(library.policy("conn-1")?.unknown).toBe("ask")
  })

  it("removes the policy of a connection it saw go away and keeps unseen imports", async () => {
    const { library } = world()
    await library.sync(["conn-1", "conn-2"])
    const imported = {
      unknown: "allow" as const,
      rules: [
        {
          match: { kind: "domain" as const, value: "friends.example" },
          verdict: "allow" as const,
          decidedAt: 10,
          origin: { surface: "web" },
        },
      ],
    }
    await library.importPolicy("conn-3", imported)
    await library.sync(["conn-1"])
    expect(library.policy("conn-1")).toEqual({ unknown: "ask", rules: [] })
    expect(library.policy("conn-2")).toBeUndefined()
    expect(library.policy("conn-3")).toEqual(imported)
  })

  it("refuses an invalid policy and keeps no policy", async () => {
    const { library } = world()
    const rule = {
      match: { kind: "address", value: "ann@example.com" },
      verdict: "allow",
      decidedAt: 1_234,
      origin: { surface: "web" },
    }
    const policy = (change: object) => ({ unknown: "ask", rules: [rule], ...change })
    await expect(library.importPolicy("conn-1", policy({ unknown: "maybe" }))).rejects.toThrow(
      "unknown senders are one of allow, ask, deny",
    )
    await expect(
      library.importPolicy("conn-1", policy({ rules: [{ ...rule, verdict: "maybe" }] })),
    ).rejects.toThrow("a sender rule's verdict is allow or deny")
    await expect(
      library.importPolicy("conn-1", policy({ rules: [{ ...rule, decidedAt: -1 }] })),
    ).rejects.toThrow("a sender rule's decidedAt is not a time in milliseconds")
    await expect(
      library.importPolicy("conn-1", policy({ rules: [{ ...rule, origin: { who: "owner-1" } }] })),
    ).rejects.toThrow("a sender rule's origin has no surface")
    await expect(
      library.importPolicy(
        "conn-1",
        policy({ rules: [{ ...rule, origin: { surface: "web", who: "" } }] }),
      ),
    ).rejects.toThrow("a sender rule's origin has an empty person")
    await expect(
      library.importPolicy(
        "conn-1",
        policy({ rules: [{ ...rule, origin: { surface: "web", place: "" } }] }),
      ),
    ).rejects.toThrow("a sender rule's origin has an empty place")
    await expect(
      library.importPolicy(
        "conn-1",
        policy({ rules: [{ ...rule, match: { kind: "address", value: "bad" } }] }),
      ),
    ).rejects.toThrow("the sender address is not an email address")
    await expect(
      library.importPolicy("conn-1", policy({ rules: [rule, { ...rule, verdict: "deny" }] })),
    ).rejects.toThrow("ann@example.com is listed twice")
    await expect(
      library.importPolicy("conn-1", policy({ rules: [{ ...rule, extra: true }] })),
    ).rejects.toThrow("a sender rule has an unknown field")
    await expect(
      library.importPolicy(
        "conn-1",
        policy({ rules: [{ ...rule, origin: { surface: "web", kind: "web" } }] }),
      ),
    ).rejects.toThrow("a sender rule's origin has an unknown field")
    await expect(
      library.importPolicy(
        "conn-1",
        policy({
          rules: [{ ...rule, match: { kind: "address", value: "ann@example.com", extra: "x" } }],
        }),
      ),
    ).rejects.toThrow("a sender match has an unknown field")
    await expect(library.importPolicy("conn-1", policy({ updatedAt: 10 }))).rejects.toThrow(
      "a sender policy has an unknown field",
    )
    expect(library.policy("conn-1")).toBeUndefined()
  })
})

describe("screening events and inquiries", () => {
  it("opens one inquiry per address, holds at most the limit, and releases on allow", async () => {
    const { library, inquiries, advance, store } = world()
    await library.sync(["conn-1"])
    const held: EventWithSender[] = [
      incoming("m1", EXTERNAL("nora@new.example")),
      incoming("m2", EXTERNAL("nora@new.example")),
      incoming("m3", EXTERNAL("nora@new.example")),
    ]
    const source = library.events(
      rawSource(() => held.splice(0)),
      "gmail",
    )
    const connection = { info: { id: "conn-1" } as never, access: undefined }
    const first = await source.poll(
      { connection, signal: new AbortController().signal, settings: {} },
      undefined,
    )
    expect(first.events).toEqual([])
    expect(first.gap).toBeUndefined()
    const open = inquiries.open()
    expect(open).toHaveLength(1)
    expect(open[0]?.choices.map((choice) => choice.id)).toEqual([
      "allow-address",
      "allow-domain",
      "deny-address",
      "deny-domain",
    ])
    const [pendingInquiry] = open
    if (pendingInquiry === undefined) throw new Error("no inquiry")
    expect((pendingInquiry.data as { waiting: number }).waiting).toBe(2)
    expect(store.holds()).toHaveLength(1)
    await inquiries.answer(pendingInquiry.id, "allow-domain")
    expect(inquiries.open()).toEqual([])
    advance(60_000)
    const next = await source.poll(
      { connection, signal: new AbortController().signal, settings: {} },
      undefined,
    )
    expect(next.events.map((event) => event.key)).toEqual(["m2", "m3"])
    expect(next.gap).toContain("1 older message(s) from nora@new.example")
    expect(store.holds()).toEqual([])
    expect(store.outbox('["conn-1","gmail"]')).toBeUndefined()
  })

  it("drops denied, anonymous and forged events without an inquiry", async () => {
    const { library, inquiries } = world()
    await library.sync(["conn-1"])
    await library.putRules(
      "conn-1",
      [{ match: { kind: "address", value: "spam@new.example" }, verdict: "deny" }],
      { surface: "web" },
    )
    const events: EventWithSender[] = [
      incoming("denied", EXTERNAL("spam@new.example")),
      incoming("anonymous", ANONYMOUS),
      incoming("forged", EXTERNAL("new@new.example", false)),
      incoming("own", undefined, true),
    ]
    const source = library.events(
      rawSource(() => events.splice(0)),
      "gmail",
    )
    const result = await source.poll(
      {
        connection: { info: { id: "conn-1" } as never, access: undefined },
        signal: new AbortController().signal,
        settings: {},
      },
      undefined,
    )
    expect(result.events.map((event) => event.key)).toEqual(["own"])
    expect(inquiries.open()).toEqual([])
  })

  it("updates the open inquiry and closes it when a rule covers the sender", async () => {
    const { library, inquiries, advance } = world()
    await library.sync(["conn-1"])
    const first = incoming("m1", EXTERNAL("nora@new.example"))
    const source = library.events(
      rawSource(() => [first, second].filter(Boolean) as EventWithSender[]),
      "gmail",
    )
    let second: EventWithSender | undefined
    const connection = { info: { id: "conn-1" } as never, access: undefined }
    await source.poll({ connection, signal: new AbortController().signal, settings: {} }, undefined)
    const [open] = inquiries.open()
    second = incoming("m2", EXTERNAL("nora@new.example"))
    advance(1_000)
    await source.poll({ connection, signal: new AbortController().signal, settings: {} }, undefined)
    const updated = inquiries.get(open?.id ?? "")
    expect(updated?.body).toContain("2 message(s) from nora@new.example")
    await library.putRules(
      "conn-1",
      [{ match: { kind: "address", value: "nora@new.example" }, verdict: "deny" }],
      { surface: "web" },
    )
    expect(inquiries.open()).toEqual([])
    expect(inquiries.get(open?.id ?? "")?.status.state).toBe("withdrawn")
  })

  it("describes the open inquiries and answers them as expired ones are dropped", async () => {
    const { library, inquiries, advance } = world()
    await library.sync(["conn-1"])
    const event = incoming("m1", EXTERNAL("nora@new.example"))
    const source = library.events(
      rawSource(() => [event]),
      "gmail",
    )
    const connection = { info: { id: "conn-1" } as never, access: undefined }
    await source.poll({ connection, signal: new AbortController().signal, settings: {} }, undefined)
    const [inquiry] = inquiries.open()
    const [held] = library.holds()
    if (held === undefined || inquiry === undefined) throw new Error("no held message")
    expect(library.view(held)).toMatchObject({
      address: "nora@new.example",
      domain: "new.example",
      waiting: 1,
      status: { state: "pending" },
    })
    advance(30 * 24 * 60 * 60_000)
    await library.expired(inquiry)
    expect(library.holds()).toEqual([])
  })
})

describe("the sender Host API", () => {
  it("shows, edits and copies the policy of the accounts", async () => {
    const { library } = world()
    await library.sync(["a", "b"])
    const api = createSenderApi({
      library,
      connections: () => [
        {
          id: "a",
          provider: "google",
          method: "oauth",
          services: ["gmail"],
          label: "ann@example.com",
          account: { subject: "s1", email: "ann@example.com", name: "Ann" },
          status: "active",
          createdAt: 1,
          authorizedAt: 1,
        },
        {
          id: "b",
          provider: "google",
          method: "oauth",
          services: ["gmail"],
          label: "bob@example.com",
          account: { subject: "s2", email: "bob@example.com", name: "Bob" },
          status: "active",
          createdAt: 1,
          authorizedAt: 1,
        },
      ],
    })
    expect(api.snapshot().accounts.map((account) => account.account)).toEqual([
      "ann@example.com",
      "bob@example.com",
    ])
    await api.putRules(
      "a",
      [{ match: { kind: "address", value: "friend@example.com" }, verdict: "allow" }],
      { surface: "web" },
    )
    expect(api.view("a").policy?.rules).toHaveLength(1)
    await api.copy("a", "b")
    expect(api.view("b").policy?.rules.map((rule) => rule.match.value)).toEqual([
      "friend@example.com",
    ])
    await api.setUnknown("a", "deny")
    expect(api.view("a").policy?.unknown).toBe("deny")
    await api.removeRule("a", { kind: "address", value: "friend@example.com" })
    expect(api.view("a").policy?.rules).toEqual([])
    expect(() => api.view("missing")).toThrow("no account")
  })

  it("imports a full policy without requiring the account", async () => {
    const { library, inquiries } = world()
    const api = createSenderApi({
      library,
      connections: () => [],
    })
    const policy = {
      unknown: "ask" as const,
      rules: [
        {
          match: { kind: "address" as const, value: "friend@example.com" },
          verdict: "allow" as const,
          decidedAt: 5,
          origin: { surface: "web" },
        },
      ],
    }
    await expect(api.importPolicy("a", policy)).resolves.toBeUndefined()
    expect(library.policy("a")).toEqual(policy)
    expect(inquiries.open()).toEqual([])
    await expect(api.importPolicy("a", policy)).rejects.toThrow("already has a sender policy")
  })
})
