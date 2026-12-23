import type {
  ConnectorEvent,
  ConnectorEventSource,
  ConnectorJson,
  ConnectorText,
  Disposer,
  Inquiry,
  InquiryAnswer,
  InquiryChoice,
  InquiryOrigin,
} from "@loutres/dsh-connectors/contract"
import { parseSenderPolicy } from "../../shared/sender-import"
import {
  type ConnectorSender,
  hiddenTally,
  judgeSender,
  normalizeSenderAddress,
  parseSenderMatch,
  parseSenderUnknown,
  SENDER_CHOICES,
  SENDER_INQUIRY_TTL_MS,
  SENDER_VERDICTS,
  type SenderChoice,
  type SenderHiddenReason,
  type SenderInquiryStatus,
  type SenderInquiryView,
  type SenderMatch,
  type SenderPolicy,
  type SenderRule,
  type SenderRuleChange,
  senderChoiceRule,
  senderChoicesFor,
  senderDomainOf,
  senderHiddenNote,
  senderHiddenRefusal,
} from "../../shared/senders"
import type { EventWithSender, MailEventSource, MailPoll } from "../../shared/source"
import type { HeldEvent, HoldRecord } from "./domain"
import type { Lock } from "./lock"
import type { SenderStore } from "./store"

export interface SenderScreen {
  admits(sender: ConnectorSender): boolean
  note(): string | undefined
}

export interface SenderAccess {
  screen(): SenderScreen
  require(sender: ConnectorSender, item: string): void
}

export interface SenderLibraryDeps {
  readonly store: SenderStore
  readonly lock: Lock
  now(): number
  readonly maxHeld: number
  readonly connectorName: (connectorId: string) => string | undefined
}

export interface SenderInquiryHandle {
  open(request: {
    readonly key: string
    readonly title: ConnectorText
    readonly body: string
    readonly choices: readonly InquiryChoice[]
    readonly ttlMs: number
    readonly context: { readonly connectionId: string }
    readonly data: ConnectorJson
  }): Promise<Inquiry>
  update(
    key: string,
    change: { readonly body: string; readonly data: ConnectorJson },
  ): Promise<Inquiry>
  withdraw(key: string): Promise<void>
  list(): readonly Inquiry[]
}

export interface SenderLibrary {
  start(connectionIds: readonly string[]): Promise<void>
  sync(connectionIds: readonly string[]): Promise<void>
  senders(connectionId: string): SenderAccess
  events<H>(source: MailEventSource<H>, connectorId: string): ConnectorEventSource<H>
  screen(
    connectionId: string,
    connectorId: string,
    events: readonly EventWithSender[],
  ): Promise<{
    readonly deliver: readonly ConnectorEvent[]
    readonly held: number
    readonly dropped: number
  }>
  policy(connectionId: string): SenderPolicy | undefined
  importPolicy(connectionId: string, input: unknown): Promise<void>
  setUnknown(connectionId: string, input: unknown): Promise<void>
  putRules(connectionId: string, input: unknown, origin: InquiryOrigin): Promise<void>
  removeRule(connectionId: string, input: unknown): Promise<void>
  copy(fromConnectionId: string, toConnectionId: string): Promise<void>
  view(record: HoldRecord): SenderInquiryView
  holds(): readonly HoldRecord[]
  answered(inquiry: Inquiry, answer: InquiryAnswer): Promise<void>
  expired(inquiry: Inquiry): Promise<void>
  subscribe(listener: () => void): Disposer
}

const SAMPLES = 3
const SAMPLE_CHARS = 200

function eventOf(held: HeldEvent): EventWithSender {
  return {
    key: held.key,
    kind: held.kind,
    occurredAt: held.occurredAt,
    summary: held.summary,
    ref: held.ref,
    sender: held.sender,
  }
}

function heldOf(event: EventWithSender, sender: ConnectorSender): HeldEvent {
  return {
    key: event.key,
    kind: event.kind,
    occurredAt: Math.max(0, Math.trunc(event.occurredAt)),
    summary: event.summary,
    ref: event.ref,
    sender,
  }
}

function parseRuleChanges(input: unknown): readonly SenderRuleChange[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error("give at least one sender rule")
  }
  const changes: SenderRuleChange[] = []
  for (const item of input as unknown[]) {
    if (typeof item !== "object" || item === null) throw new Error("a sender rule is an object")
    const { match, verdict } = item as { readonly match?: unknown; readonly verdict?: unknown }
    if (!SENDER_VERDICTS.includes(verdict as never)) {
      throw new Error("a sender rule's verdict is allow or deny")
    }
    const parsed = parseSenderMatch(match)
    if (
      changes.some(
        (change) => change.match.kind === parsed.kind && change.match.value === parsed.value,
      )
    ) {
      throw new Error(`${parsed.value} is listed twice`)
    }
    changes.push({ match: parsed, verdict: verdict as SenderRuleChange["verdict"] })
  }
  return changes
}

function holdKey(connectionId: string, address: string): string {
  return JSON.stringify([connectionId, address])
}

function streamKey(connectionId: string, connectorId: string): string {
  return JSON.stringify([connectionId, connectorId])
}

function inquiryDataOf(record: HoldRecord): ConnectorJson {
  return {
    connectionId: record.connectionId,
    connectorId: record.connectorId,
    address: record.address,
    arrived: record.arrived,
    waiting: record.held.length,
  }
}

function inquiryTitle(address: string): ConnectorText {
  return {
    en: `Allow mail from ${address}?`,
    ja: `${address} からのメールを許可しますか？`,
  }
}

function inquiryBody(record: HoldRecord): string {
  const samples = record.held
    .slice(-SAMPLES)
    .reverse()
    .map((held) => `- ${held.summary.slice(0, SAMPLE_CHARS)}`)
  return [
    `${record.held.length} message(s) from ${record.address} are waiting for your decision.`,
    ...(samples.length === 0 ? [] : ["", "Latest:", ...samples]),
  ].join("\n")
}

function choicesFor(address: string): readonly InquiryChoice[] {
  return senderChoicesFor(address).map((choice) => {
    const rule = senderChoiceRule(choice, address)
    const label =
      choice === "allow-address"
        ? `Allow ${address}`
        : choice === "allow-domain"
          ? `Allow everyone at ${senderDomainOf(address)}`
          : choice === "deny-address"
            ? `Deny ${address}`
            : `Deny everyone at ${senderDomainOf(address)}`
    return {
      id: choice,
      label: { en: label },
      tone: rule.verdict === "allow" ? "allow" : "deny",
    }
  })
}

function parseInquiryData(inquiry: Inquiry): {
  readonly connectionId: string
  readonly connectorId: string
  readonly address: string
} {
  const data = inquiry.data as {
    readonly connectionId?: unknown
    readonly connectorId?: unknown
    readonly address?: unknown
  } | null
  if (
    data === null ||
    typeof data !== "object" ||
    typeof data.connectionId !== "string" ||
    typeof data.connectorId !== "string" ||
    typeof data.address !== "string"
  ) {
    throw new Error(`the sender inquiry "${inquiry.id}" has no account and sender`)
  }
  return {
    connectionId: data.connectionId,
    connectorId: data.connectorId,
    address: data.address,
  }
}

export function createSenderLibrary(
  deps: SenderLibraryDeps,
  inquiries: SenderInquiryHandle,
): SenderLibrary {
  const { store, lock } = deps
  let seen: ReadonlySet<string> = new Set()

  const requirePolicy = (connectionId: string): SenderPolicy => {
    const policy = store.policy(connectionId)
    if (policy === undefined) {
      throw new Error(
        "this account has no sender policy yet; its owner chooses one in the connector's settings",
      )
    }
    return policy
  }

  const view = (record: HoldRecord): SenderInquiryView => {
    const name = deps.connectorName(record.connectorId)
    return {
      id: record.key,
      connectionId: record.connectionId,
      account: record.connectionId,
      connector: { id: record.connectorId, ...(name === undefined ? {} : { name }) },
      address: record.address,
      domain: senderDomainOf(record.address),
      choices: senderChoicesFor(record.address),
      waiting: record.held.length,
      samples: record.held
        .slice(-SAMPLES)
        .reverse()
        .map((held) => held.summary.slice(0, SAMPLE_CHARS)),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      expiresAt: record.createdAt + SENDER_INQUIRY_TTL_MS,
      status: { state: "pending" },
    }
  }

  const withdrawIfOpen = async (key: string): Promise<void> => {
    const open = inquiries
      .list()
      .some((inquiry) => inquiry.key === key && inquiry.status.state === "open")
    if (open) await inquiries.withdraw(key)
  }

  const release = async (record: HoldRecord, gapAddress?: string): Promise<void> => {
    const missed = record.arrived - record.held.length
    const stream = streamKey(record.connectionId, record.connectorId)
    const previous = store.outbox(stream)
    const gap =
      missed > 0
        ? `${missed} older message(s) from ${gapAddress ?? record.address} arrived while waiting for the owner's decision and are not listed; search the mailbox for them`
        : undefined
    const gaps = [previous?.gap, gap].filter((text): text is string => text !== undefined)
    await store.putOutbox({
      stream,
      events: [...(previous?.events ?? []), ...record.held],
      ...(gaps.length === 0 ? {} : { gap: gaps.join("\n") }),
    })
    await store.deleteHold(record.key)
    await withdrawIfOpen(record.key)
  }

  const drop = async (record: HoldRecord): Promise<void> => {
    await store.deleteHold(record.key)
    await withdrawIfOpen(record.key)
  }

  const settle = async (connectionId: string): Promise<void> => {
    const policy = store.policy(connectionId)
    if (policy === undefined) return
    for (const record of store.holds().filter((hold) => hold.connectionId === connectionId)) {
      const judgement = judgeSender(policy, {
        kind: "external",
        address: record.address,
        verified: true,
      })
      if (judgement.visible) await release(record)
      else if (!judgement.inquire) await drop(record)
    }
  }

  const hold = async (
    connectionId: string,
    connectorId: string,
    address: string,
    events: readonly HeldEvent[],
  ): Promise<void> => {
    const key = holdKey(connectionId, address)
    const open = store.hold(key)
    const known = new Set(open?.held.map((held) => held.key) ?? [])
    const fresh = events.filter((held) => !known.has(held.key))
    if (open !== undefined && fresh.length === 0) return
    const now = deps.now()
    const held = [...(open?.held ?? []), ...fresh].slice(-deps.maxHeld)
    const record: HoldRecord = {
      key,
      connectionId,
      connectorId,
      address,
      held,
      arrived: (open?.arrived ?? 0) + fresh.length,
      createdAt: open?.createdAt ?? now,
      updatedAt: now,
    }
    await store.putHold(record)
    if (open === undefined) {
      await inquiries.open({
        key,
        title: inquiryTitle(address),
        body: inquiryBody(record),
        choices: choicesFor(address),
        ttlMs: SENDER_INQUIRY_TTL_MS,
        context: { connectionId },
        data: inquiryDataOf(record),
      })
    } else {
      await inquiries.update(key, { body: inquiryBody(record), data: inquiryDataOf(record) })
    }
  }

  const screen = async (
    connectionId: string,
    connectorId: string,
    events: readonly EventWithSender[],
  ): Promise<{
    readonly deliver: readonly ConnectorEvent[]
    readonly held: number
    readonly dropped: number
  }> => {
    const policy = requirePolicy(connectionId)
    const deliver: ConnectorEvent[] = []
    const holding = new Map<string, HeldEvent[]>()
    let dropped = 0
    for (const event of events) {
      if (event.own === true) {
        deliver.push(event)
        continue
      }
      const sender = event.sender
      if (sender === undefined) throw new Error(`event "${event.key}" names no sender`)
      const judgement = judgeSender(policy, sender)
      if (judgement.visible) {
        deliver.push(event)
        continue
      }
      const address =
        sender.kind === "external" ? normalizeSenderAddress(sender.address) : undefined
      if (!judgement.inquire || address === undefined) {
        dropped += 1
        continue
      }
      const list = holding.get(address) ?? []
      list.push(heldOf(event, { kind: "external", address, verified: true }))
      holding.set(address, list)
    }
    for (const [address, held] of holding) await hold(connectionId, connectorId, address, held)
    return {
      deliver,
      held: [...holding.values()].reduce((sum, list) => sum + list.length, 0),
      dropped,
    }
  }

  const applyAnswer = async (
    connectionId: string,
    connectorId: string,
    address: string,
    choice: string,
    origin: InquiryOrigin,
    at: number,
  ): Promise<void> => {
    if (!SENDER_CHOICES.includes(choice as SenderChoice)) {
      throw new Error(`a sender answer is one of ${SENDER_CHOICES.join(", ")}`)
    }
    if (!senderChoicesFor(address).includes(choice as SenderChoice)) {
      throw new Error(`${choice} is not offered for ${address}`)
    }
    const parsed = choice as SenderChoice
    requirePolicy(connectionId)
    await store.putRules(connectionId, [
      { ...senderChoiceRule(parsed, address), decidedAt: at, origin },
    ])
    const key = holdKey(connectionId, address)
    const record = store.hold(key)
    if (record !== undefined) {
      if (parsed.startsWith("allow")) await release(record)
      else await drop(record)
    }
    await settle(connectionId)
    void connectorId
  }

  return {
    async start(connectionIds) {
      await lock.run(async () => {
        for (const connectionId of connectionIds) {
          if (store.policy(connectionId) === undefined) {
            await store.setUnknown(connectionId, "ask")
          }
        }
      })
    },
    async sync(connectionIds) {
      await lock.run(async () => {
        const current = new Set(connectionIds)
        for (const connectionId of connectionIds) {
          if (store.policy(connectionId) === undefined) {
            await store.setUnknown(connectionId, "ask")
          }
        }
        for (const record of store.policies()) {
          if (!current.has(record.connectionId) && seen.has(record.connectionId)) {
            await store.deletePolicy(record.connectionId)
          }
        }
        seen = current
      })
    },
    senders(connectionId) {
      return {
        screen() {
          const policy = requirePolicy(connectionId)
          const hidden: SenderHiddenReason[] = []
          return {
            admits(sender) {
              const judgement = judgeSender(policy, sender)
              if (judgement.visible) return true
              hidden.push(judgement.reason)
              return false
            },
            note: () => senderHiddenNote(hiddenTally(hidden)),
          }
        },
        require(sender, item) {
          if (!judgeSender(requirePolicy(connectionId), sender).visible) {
            throw new Error(senderHiddenRefusal(item))
          }
        },
      }
    },
    events<H>(source: MailEventSource<H>, connectorId: string): ConnectorEventSource<H> {
      return {
        kinds: source.kinds,
        urgency: source.urgency,
        intervalMs: source.intervalMs,
        async poll(src, cursor) {
          return lock.run(async () => {
            const connectionId = src.connection.info.id
            requirePolicy(connectionId)
            const poll: MailPoll = await source.poll(src, cursor)
            const screened = await screen(connectionId, connectorId, poll.events)
            const stream = streamKey(connectionId, connectorId)
            const released = store.outbox(stream)
            if (released !== undefined) await store.deleteOutbox(stream)
            const gaps = [released?.gap, poll.gap].filter(
              (text): text is string => text !== undefined && text !== "",
            )
            return {
              events: [...(released?.events.map(eventOf) ?? []), ...screened.deliver],
              cursor: poll.cursor,
              ...(gaps.length === 0 ? {} : { gap: gaps.join("\n") }),
            }
          })
        },
      }
    },
    screen(connectionId, connectorId, events) {
      return lock.run(() => screen(connectionId, connectorId, events))
    },
    policy: (connectionId) => store.policy(connectionId),
    importPolicy: (connectionId, input) =>
      lock.run(async () => {
        if (store.policy(connectionId) !== undefined) {
          throw new Error(`account "${connectionId}" already has a sender policy`)
        }
        await store.replace(connectionId, parseSenderPolicy(input))
      }),
    setUnknown: (connectionId, input) =>
      lock.run(async () => {
        await store.setUnknown(connectionId, parseSenderUnknown(input))
        await settle(connectionId)
      }),
    putRules: (connectionId, input, origin) =>
      lock.run(async () => {
        requirePolicy(connectionId)
        const at = deps.now()
        const rules: SenderRule[] = parseRuleChanges(input).map((change) => ({
          ...change,
          decidedAt: at,
          origin,
        }))
        await store.putRules(connectionId, rules)
        await settle(connectionId)
      }),
    removeRule: (connectionId, input) =>
      lock.run(async () => {
        requirePolicy(connectionId)
        const match: SenderMatch = parseSenderMatch(input)
        await store.removeRule(connectionId, match)
        await settle(connectionId)
      }),
    copy: (fromConnectionId, toConnectionId) =>
      lock.run(async () => {
        if (fromConnectionId === toConnectionId) throw new Error("copy to another account")
        const policy = requirePolicy(fromConnectionId)
        await store.replace(toConnectionId, policy)
        await settle(toConnectionId)
      }),
    view,
    holds: () => store.holds(),
    answered: (inquiry, answer) =>
      lock.run(async () => {
        const data = parseInquiryData(inquiry)
        await applyAnswer(
          data.connectionId,
          data.connectorId,
          data.address,
          answer.choice,
          answer.origin,
          answer.at,
        )
      }),
    expired: (inquiry) =>
      lock.run(async () => {
        const key = inquiry.key
        if (store.hold(key) !== undefined) await store.deleteHold(key)
      }),
    subscribe: (listener) => store.subscribe(listener),
  }
}

export type { SenderInquiryStatus, SenderRuleChange }
