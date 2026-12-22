import {
  type ConnectorInquiries,
  type ConnectorText,
  INQUIRY_ID,
  type Inquiry,
  type InquiryAnswer,
  type InquiryAnswerResult,
  type InquiryChoice,
  type InquiryContext,
  type InquiryOwner,
  type InquiryOwnerHandle,
  type InquiryRequest,
  type InquiryState,
} from "../../contract"
import {
  INQUIRY_RETENTION_MS,
  inquiryRequestProblem,
  inquiryUpdateProblem,
} from "../../shared/inquiries"
import { createWriteQueue, type OwnedWriteQueue } from "../queue"
import type { ConnectorTable } from "../repository"
import { createInquiryStore } from "./store"

export interface InquiryDeps {
  readonly inquiries: ConnectorTable<Inquiry>
  readonly newId: () => string
  readonly now: () => number
  readonly later: (ms: number, work: () => void) => () => void
  readonly warn: (message: string) => void
}

export interface InquiryRuntime {
  readonly inquiries: ConnectorInquiries
  dispose(): Promise<void>
}

type AnswerStep =
  | { readonly kind: "result"; readonly result: InquiryAnswerResult }
  | {
      readonly kind: "expired"
      readonly inquiry: Inquiry
      readonly owner: InquiryOwner | undefined
    }
  | {
      readonly kind: "answered"
      readonly inquiry: Inquiry
      readonly answer: InquiryAnswer
      readonly owner: InquiryOwner
    }

interface TimerHandle {
  cancelled: boolean
  cancel: () => void
}

const MAX_TIMER_MS = 2_147_000_000
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const byCreatedAt = (left: Inquiry, right: Inquiry): number =>
  left.createdAt - right.createdAt || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)

const copyText = (text: ConnectorText): ConnectorText => ({
  en: text.en,
  ...(text.ja === undefined ? {} : { ja: text.ja }),
})

const copyChoice = (choice: InquiryChoice): InquiryChoice => ({
  id: choice.id,
  label: copyText(choice.label),
  tone: choice.tone,
})

const copyContext = (context: InquiryContext): InquiryContext => ({
  ...(context.entryId === undefined ? {} : { entryId: context.entryId }),
  ...(context.connectionId === undefined ? {} : { connectionId: context.connectionId }),
})

export function createInquiries(deps: InquiryDeps): InquiryRuntime {
  const storage = createWriteQueue()
  const store = createInquiryStore({ inquiries: deps.inquiries, queue: storage })
  const lock: OwnedWriteQueue = createWriteQueue()
  const owners = new Map<string, InquiryOwner>()
  const timers = new Map<string, TimerHandle>()
  const listeners = new Set<() => void>()
  let closed = false

  const notify = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (error) {
        deps.warn(`connector-hub: an inquiry listener failed: ${messageOf(error)}`)
      }
    }
  }

  const cancelTimer = (inquiryId: string): void => {
    const timer = timers.get(inquiryId)
    if (timer === undefined) return
    timer.cancelled = true
    timer.cancel()
    timers.delete(inquiryId)
  }

  const armTimer = (inquiryId: string, dueAt: number, work: () => Promise<void>): void => {
    if (closed) return
    cancelTimer(inquiryId)
    const handle: TimerHandle = { cancelled: false, cancel: () => {} }
    timers.set(inquiryId, handle)
    const arm = (): void => {
      if (handle.cancelled || closed) return
      const remaining = dueAt - deps.now()
      if (remaining <= 0) {
        handle.cancelled = true
        if (timers.get(inquiryId) === handle) timers.delete(inquiryId)
        void work().catch((error: unknown) => {
          deps.warn(
            `connector-hub: could not process the deadline of inquiry "${inquiryId}": ${messageOf(error)}`,
          )
        })
        return
      }
      handle.cancel = deps.later(Math.min(remaining, MAX_TIMER_MS), () => {
        if (handle.cancelled) return
        arm()
      })
    }
    arm()
  }

  const scheduleFor = (record: Inquiry): void => {
    if (record.status.state === "open") {
      armTimer(record.id, record.expiresAt, () => expireTimer(record.id))
    } else {
      armTimer(record.id, record.updatedAt + INQUIRY_RETENTION_MS, () => sweepTimer(record.id))
    }
  }

  const settle = async (record: Inquiry, status: InquiryState, at: number): Promise<Inquiry> => {
    const next: Inquiry = { ...record, updatedAt: at, status }
    await store.put(next)
    cancelTimer(record.id)
    scheduleFor(next)
    notify()
    return next
  }

  const notifyExpired = async (
    owner: InquiryOwner | undefined,
    inquiry: Inquiry,
  ): Promise<void> => {
    if (owner?.expired === undefined) return
    try {
      await owner.expired(inquiry)
    } catch (error) {
      deps.warn(
        `connector-hub: the inquiry owner "${owner.id}" failed to handle the expiry of inquiry "${inquiry.id}": ${messageOf(error)}`,
      )
    }
  }

  const notifyAnswered = async (
    owner: InquiryOwner,
    inquiry: Inquiry,
    answer: InquiryAnswer,
  ): Promise<void> => {
    try {
      await owner.answered(inquiry, answer)
    } catch (error) {
      deps.warn(
        `connector-hub: the inquiry owner "${owner.id}" failed to handle the answer to inquiry "${inquiry.id}": ${messageOf(error)}`,
      )
    }
  }

  async function expireTimer(inquiryId: string): Promise<void> {
    if (closed) return
    const outcome = await lock.run(async () => {
      const record = store.get(inquiryId)
      if (record === undefined || record.status.state !== "open") return undefined
      const at = deps.now()
      if (at < record.expiresAt) {
        scheduleFor(record)
        return undefined
      }
      const expired = await settle(record, { state: "expired", at }, at)
      return { inquiry: expired, owner: owners.get(expired.owner) }
    })
    if (outcome === undefined) return
    await notifyExpired(outcome.owner, outcome.inquiry)
  }

  async function sweepTimer(inquiryId: string): Promise<void> {
    if (closed) return
    await lock.run(async () => {
      const record = store.get(inquiryId)
      if (record === undefined) return
      if (record.status.state === "open") {
        scheduleFor(record)
        return
      }
      const at = deps.now()
      if (at < record.updatedAt + INQUIRY_RETENTION_MS) {
        scheduleFor(record)
        return
      }
      cancelTimer(inquiryId)
      await store.delete(inquiryId)
      notify()
    })
  }

  const recordsOfOwner = (ownerId: string): readonly Inquiry[] =>
    store
      .list()
      .filter((record) => record.owner === ownerId)
      .sort(byCreatedAt)

  const openOf = (ownerId: string, key: string): Inquiry | undefined =>
    store
      .list()
      .find(
        (record) =>
          record.owner === ownerId && record.key === key && record.status.state === "open",
      )

  const recordOf = (
    inquiryId: string,
    ownerId: string,
    request: Omit<InquiryRequest, "owner">,
    now: number,
  ): Inquiry => ({
    id: inquiryId,
    owner: ownerId,
    key: request.key,
    title: copyText(request.title),
    body: request.body,
    choices: request.choices.map(copyChoice),
    context: copyContext(request.context),
    data: structuredClone(request.data),
    createdAt: now,
    updatedAt: now,
    expiresAt: now + request.ttlMs,
    status: { state: "open" },
  })

  const registerOwner = (owner: InquiryOwner): InquiryOwnerHandle => {
    if (closed) throw new Error("connector-hub: the connector inquiries are closed")
    if (typeof owner.id !== "string" || owner.id === "") {
      throw new Error("connector-hub: an inquiry owner needs an id")
    }
    if (owners.has(owner.id)) {
      throw new Error(`connector-hub: an inquiry owner "${owner.id}" is already registered`)
    }
    owners.set(owner.id, owner)
    let disposed = false
    const live = (): boolean => !closed && !disposed && owners.get(owner.id) === owner
    const requireLive = (): void => {
      if (!live()) {
        throw new Error(`connector-hub: the inquiry owner "${owner.id}" is not registered`)
      }
    }
    return {
      async open(request) {
        return lock.run(async () => {
          requireLive()
          const problem = inquiryRequestProblem(request)
          if (problem !== undefined) throw new Error(`connector-hub: ${problem}`)
          if (openOf(owner.id, request.key) !== undefined) {
            throw new Error(
              `connector-hub: the inquiry owner "${owner.id}" already has an open inquiry for key "${request.key}"`,
            )
          }
          const id = deps.newId()
          if (!INQUIRY_ID.test(id)) {
            throw new Error(`connector-hub: "${id}" is not a valid inquiry id`)
          }
          if (store.get(id) !== undefined) {
            throw new Error(`connector-hub: the inquiry id "${id}" is already used`)
          }
          const record = recordOf(id, owner.id, request, deps.now())
          await store.put(record)
          scheduleFor(record)
          notify()
          return record
        })
      },
      async update(key, change) {
        return lock.run(async () => {
          requireLive()
          const problem = inquiryUpdateProblem(change)
          if (problem !== undefined) throw new Error(`connector-hub: ${problem}`)
          const record = openOf(owner.id, key)
          if (record === undefined) {
            throw new Error(
              `connector-hub: the inquiry owner "${owner.id}" has no open inquiry for key "${key}"`,
            )
          }
          const next: Inquiry = {
            ...record,
            body: change.body,
            data: structuredClone(change.data),
            updatedAt: deps.now(),
          }
          await store.put(next)
          notify()
          return next
        })
      },
      async withdraw(key) {
        await lock.run(async () => {
          requireLive()
          const record = openOf(owner.id, key)
          if (record === undefined) {
            throw new Error(
              `connector-hub: the inquiry owner "${owner.id}" has no open inquiry for key "${key}"`,
            )
          }
          const at = deps.now()
          await settle(record, { state: "withdrawn", at }, at)
        })
      },
      list() {
        return recordsOfOwner(owner.id)
      },
      dispose() {
        if (disposed) return
        disposed = true
        if (owners.get(owner.id) === owner) owners.delete(owner.id)
      },
    }
  }

  const inquiries: ConnectorInquiries = {
    registerOwner,
    open() {
      return store
        .list()
        .filter((record) => record.status.state === "open")
        .sort(byCreatedAt)
    },
    get(inquiryId) {
      return store.get(inquiryId)
    },
    async answer(inquiryId, choice, origin): Promise<InquiryAnswerResult> {
      const result = await lock.run<AnswerStep>(async () => {
        const record = store.get(inquiryId)
        if (record === undefined) {
          return { kind: "result", result: { ok: false, reason: "not-found" } }
        }
        if (record.status.state === "open" && deps.now() >= record.expiresAt) {
          const at = deps.now()
          const expired = await settle(record, { state: "expired", at }, at)
          return {
            kind: "expired",
            inquiry: expired,
            owner: owners.get(expired.owner),
          }
        }
        if (record.status.state !== "open") {
          return { kind: "result", result: { ok: false, reason: "closed" } }
        }
        if (!record.choices.some((item) => item.id === choice)) {
          return { kind: "result", result: { ok: false, reason: "unknown-choice" } }
        }
        const owner = owners.get(record.owner)
        if (owner === undefined) {
          return { kind: "result", result: { ok: false, reason: "no-owner" } }
        }
        const at = deps.now()
        const answer: InquiryAnswer = {
          choice,
          at,
          origin: {
            surface: origin.surface,
            ...(origin.who === undefined ? {} : { who: origin.who }),
          },
        }
        const answered = await settle(record, { state: "answered", answer }, at)
        return { kind: "answered", inquiry: answered, answer, owner }
      })
      if (result.kind === "result") return result.result
      if (result.kind === "expired") {
        await notifyExpired(result.owner, result.inquiry)
        return { ok: false, reason: "closed" }
      }
      await notifyAnswered(result.owner, result.inquiry, result.answer)
      return { ok: true, inquiry: result.inquiry }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }

  for (const record of store.list()) scheduleFor(record)

  return {
    inquiries,
    async dispose() {
      if (closed) return
      closed = true
      for (const timer of [...timers.values()]) {
        timer.cancelled = true
        timer.cancel()
      }
      timers.clear()
      owners.clear()
      listeners.clear()
      await lock.idle()
      await storage.idle()
    },
  }
}
