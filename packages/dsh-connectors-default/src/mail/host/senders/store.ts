import {
  type SenderMatch,
  type SenderPolicy,
  type SenderRule,
  type SenderUnknown,
  sameSenderMatch,
  startingSenderPolicy,
} from "../../shared/senders"
import type { WriteQueue } from "../queue"
import type { HeldEvent, HoldRecord, OutboxRecord, SenderPolicyRecord } from "./domain"

export interface SenderTable<V> {
  get(key: string): V | undefined
  entries(): Iterable<[string, V]>
  put(key: string, value: V): Promise<void>
  delete(key: string): Promise<boolean>
}

export interface SenderStoreDeps {
  readonly queue: WriteQueue
  policies: SenderTable<SenderPolicyRecord>
  holds: SenderTable<HoldRecord>
  outbox: SenderTable<OutboxRecord>
  now(): number
}

export interface SenderStore {
  ensure(connectionId: string, unknown: SenderUnknown): Promise<void>
  policy(connectionId: string): SenderPolicy | undefined
  policies(): readonly SenderPolicyRecord[]
  setUnknown(connectionId: string, unknown: SenderUnknown): Promise<void>
  putRules(connectionId: string, rules: readonly SenderRule[]): Promise<void>
  removeRule(connectionId: string, match: SenderMatch): Promise<void>
  deletePolicy(connectionId: string): Promise<void>
  replace(connectionId: string, policy: SenderPolicy): Promise<void>
  hold(key: string): HoldRecord | undefined
  holds(): readonly HoldRecord[]
  putHold(record: HoldRecord): Promise<void>
  deleteHold(key: string): Promise<void>
  outbox(stream: string): OutboxRecord | undefined
  putOutbox(record: OutboxRecord): Promise<void>
  deleteOutbox(stream: string): Promise<void>
  subscribe(listener: () => void): () => void
}

export function createSenderStore(deps: SenderStoreDeps): SenderStore {
  const listeners = new Set<() => void>()
  const write = async (work: () => Promise<unknown>) => {
    await deps.queue.run(work)
    for (const listener of [...listeners]) listener()
  }
  const recordOf = (connectionId: string, policy: SenderPolicy): SenderPolicyRecord => ({
    connectionId,
    unknown: policy.unknown,
    rules: policy.rules.map((rule) => ({
      match: { ...rule.match },
      verdict: rule.verdict,
      decidedAt: rule.decidedAt,
      origin: { ...rule.origin },
    })),
    updatedAt: deps.now(),
  })
  const require = (connectionId: string) => {
    const record = deps.policies.get(connectionId)
    if (record === undefined) throw new Error(`account "${connectionId}" has no sender policy`)
    return record
  }
  const save = (connectionId: string, policy: SenderPolicy) =>
    deps.policies.put(connectionId, recordOf(connectionId, policy))

  return {
    ensure: (connectionId, unknown) =>
      write(async () => {
        if (deps.policies.get(connectionId) !== undefined) return
        await save(connectionId, startingSenderPolicy(unknown === "ask" ? "connected" : "migrated"))
        const current = deps.policies.get(connectionId)
        if (current !== undefined && current.unknown !== unknown) {
          await save(connectionId, { unknown, rules: current.rules })
        }
      }),
    policy(connectionId) {
      const record = deps.policies.get(connectionId)
      return record === undefined ? undefined : { unknown: record.unknown, rules: record.rules }
    },
    policies: () => [...deps.policies.entries()].map(([, record]) => record),
    setUnknown: (connectionId, unknown) =>
      write(async () => {
        const current = deps.policies.get(connectionId)
        await save(connectionId, { unknown, rules: current?.rules ?? [] })
      }),
    putRules: (connectionId, rules) =>
      write(async () => {
        const current = require(connectionId)
        const kept = current.rules.filter(
          (existing) => !rules.some((rule) => sameSenderMatch(rule.match, existing.match)),
        )
        await save(connectionId, { unknown: current.unknown, rules: [...kept, ...rules] })
      }),
    removeRule: (connectionId, match) =>
      write(async () => {
        const current = require(connectionId)
        await save(connectionId, {
          unknown: current.unknown,
          rules: current.rules.filter((rule) => !sameSenderMatch(rule.match, match)),
        })
      }),
    deletePolicy: (connectionId) =>
      write(async () => {
        await deps.policies.delete(connectionId)
      }),
    replace: (connectionId, policy) => write(() => save(connectionId, policy)),
    hold: (key) => deps.holds.get(key),
    holds: () => [...deps.holds.entries()].map(([, record]) => record),
    putHold: (record) => write(() => deps.holds.put(record.key, record)),
    deleteHold: (key) =>
      write(async () => {
        await deps.holds.delete(key)
      }),
    outbox: (stream) => deps.outbox.get(stream),
    putOutbox: (record) => write(() => deps.outbox.put(record.stream, record)),
    deleteOutbox: (stream) =>
      write(async () => {
        await deps.outbox.delete(stream)
      }),
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type { HeldEvent }
