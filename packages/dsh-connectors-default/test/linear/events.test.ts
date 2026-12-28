import type { ConnectorJson } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import { ANN, BOB } from "./support/fake-linear"
import { linearSetup } from "./support/setup"

interface Cursor {
  readonly createdAt: string | null
  readonly ids: readonly string[]
}

const asCursor = (value: ConnectorJson): Cursor => value as unknown as Cursor

async function world() {
  const setup = await linearSetup()
  const view = await setup.ready()
  const record = setup.connectionStore.get(view.id)
  if (record === undefined) throw new Error("no connection")
  const opened = await setup.open(record, new AbortController().signal)
  const events = setup.connector.events
  if (events === undefined) throw new Error("no events")
  const poll = (cursor?: ConnectorJson) =>
    events.poll(
      {
        connection: opened.connection as never,
        signal: new AbortController().signal,
        settings: {},
      },
      cursor,
    )
  return { setup, events, poll }
}

const iso = (ms: number) => new Date(ms).toISOString()
const BASE = Date.parse("2026-12-02T00:00:00.000Z")

describe("Linear notification events", () => {
  it("declares the event kinds and baselines the first poll without emitting old notifications", async () => {
    const { setup, events, poll } = await world()
    expect(events.urgency).toBe("batched")
    expect(events.intervalMs).toBe(120_000)
    expect(events.kinds.map((kind) => kind.kind)).toEqual([
      "linear.issue.assigned",
      "linear.issue.unassigned",
      "linear.issue.mentioned",
      "linear.issue.commented",
      "linear.issue.status_changed",
      "linear.issue.reaction",
      "linear.notification.other",
    ])
    const old = setup.fake.addNotification({
      type: "issueAssignedToYou",
      issueId: "issue-1",
      actorId: ANN.id,
      createdAt: "2026-12-01T10:00:00.000Z",
    })
    const first = await poll(undefined)
    expect(first.events).toEqual([])
    expect(first.cursor).toEqual({
      createdAt: "2026-12-01T10:00:00.000Z",
      ids: [old.id],
    })
    const fresh = setup.fake.addNotification({
      type: "issueNewComment",
      issueId: "issue-1",
      commentId: "comment-1",
      actorId: BOB.id,
      createdAt: "2026-12-02T10:00:00.000Z",
    })
    const second = await poll(first.cursor)
    expect(second.events).toEqual([
      {
        key: `linear:notification:${fresh.id}`,
        kind: "linear.issue.commented",
        occurredAt: Date.parse("2026-12-02T10:00:00.000Z"),
        summary: expect.stringContaining("ENG-1 Fix login"),
        ref: {
          notification_id: fresh.id,
          type: "issueNewComment",
          issue_id: "issue-1",
          issue_identifier: "ENG-1",
          comment_id: "comment-1",
          url: "https://linear.app/acme/issue/ENG-1/fix-login",
        },
      },
    ])
    expect(second.events[0]?.summary).toContain("Bob")
    expect(second.events[0]?.summary).toContain("I can reproduce it with a trailing space.")
    expect(second.events[0]).not.toHaveProperty("own")
    expect(second.cursor).toEqual({
      createdAt: "2026-12-02T10:00:00.000Z",
      ids: [fresh.id],
    })
    expect(setup.fake.notifications.get(old.id)?.readAt).toBeNull()
    expect(setup.fake.notifications.get(fresh.id)?.readAt).toBeNull()
  })

  it("maps notification types to kinds, marks own actions and sorts old first", async () => {
    const { setup, poll } = await world()
    const first = await poll(undefined)
    expect(first.cursor).toEqual({ createdAt: null, ids: [] })
    const assigned = setup.fake.addNotification({
      type: "issueAssignedToYou",
      issueId: "issue-1",
      actorId: ANN.id,
      createdAt: iso(BASE + 1000),
    })
    const unassigned = setup.fake.addNotification({
      type: "issueUnassignedFromYou",
      issueId: "issue-1",
      actorId: null,
      createdAt: iso(BASE + 2000),
    })
    setup.fake.addNotification({
      type: "issueMention",
      issueId: "issue-1",
      actorId: BOB.id,
      createdAt: iso(BASE + 3000),
    })
    setup.fake.addNotification({
      type: "issueCommentMention",
      issueId: "issue-1",
      commentId: "comment-1",
      actorId: BOB.id,
      createdAt: iso(BASE + 4000),
    })
    setup.fake.addNotification({
      type: "issueNewComment",
      issueId: "issue-1",
      commentId: "comment-1",
      actorId: BOB.id,
      createdAt: iso(BASE + 5000),
    })
    setup.fake.addNotification({
      type: "issueStatusChanged",
      issueId: "issue-1",
      actorId: BOB.id,
      createdAt: iso(BASE + 6000),
    })
    setup.fake.addNotification({
      type: "issueCommentReaction",
      issueId: "issue-1",
      commentId: "comment-1",
      actorId: BOB.id,
      createdAt: iso(BASE + 7000),
    })
    setup.fake.addNotification({
      type: "issueEmojiReaction",
      issueId: "issue-1",
      actorId: BOB.id,
      createdAt: iso(BASE + 8000),
    })
    setup.fake.addNotification({
      type: "projectUpdate",
      actorId: BOB.id,
      createdAt: iso(BASE + 9000),
    })
    const second = await poll(first.cursor)
    expect(second.events.map((event) => event.kind)).toEqual([
      "linear.issue.assigned",
      "linear.issue.unassigned",
      "linear.issue.mentioned",
      "linear.issue.mentioned",
      "linear.issue.commented",
      "linear.issue.status_changed",
      "linear.issue.reaction",
      "linear.issue.reaction",
      "linear.notification.other",
    ])
    expect(second.events.map((event) => event.occurredAt)).toEqual([
      BASE + 1000,
      BASE + 2000,
      BASE + 3000,
      BASE + 4000,
      BASE + 5000,
      BASE + 6000,
      BASE + 7000,
      BASE + 8000,
      BASE + 9000,
    ])
    const assignedEvent = second.events.find(
      (event) => (event.ref as { notification_id: string }).notification_id === assigned.id,
    )
    expect(assignedEvent).toMatchObject({
      kind: "linear.issue.assigned",
      own: true,
      summary: expect.stringContaining("Ann"),
    })
    const unassignedEvent = second.events.find(
      (event) => (event.ref as { notification_id: string }).notification_id === unassigned.id,
    )
    expect(unassignedEvent?.summary).not.toContain(" by ")
    expect(unassignedEvent).not.toHaveProperty("own")
    expect(second.events[5]?.summary).toContain("Status changed")
    expect(second.events[5]?.summary).toContain("ENG-1 Fix login")
    expect(second.events[5]?.summary).toContain("Bob")
    expect(second.events[8]?.summary).toBe("projectUpdate by Bob")
    expect(second.events[8]?.ref).toEqual({
      notification_id: expect.any(String),
      type: "projectUpdate",
      issue_id: null,
      issue_identifier: null,
      comment_id: null,
      url: null,
    })
  })

  it("skips notifications at the cursor boundary and keeps newer ones at the same time", async () => {
    const { setup, poll } = await world()
    const first = await poll(undefined)
    const boundary = setup.fake.addNotification({
      type: "issueAssignedToYou",
      issueId: "issue-1",
      actorId: BOB.id,
      createdAt: iso(BASE),
    })
    const second = await poll(first.cursor)
    expect(second.events.map((event) => event.key)).toEqual([`linear:notification:${boundary.id}`])
    expect(second.cursor).toEqual({ createdAt: iso(BASE), ids: [boundary.id] })
    const newer = setup.fake.addNotification({
      type: "issueAssignedToYou",
      issueId: "issue-1",
      actorId: BOB.id,
      createdAt: iso(BASE),
    })
    const third = await poll(second.cursor)
    expect(third.events.map((event) => event.key)).toEqual([`linear:notification:${newer.id}`])
    const cursor = asCursor(third.cursor)
    expect(cursor.createdAt).toBe(iso(BASE))
    expect([...cursor.ids].sort()).toEqual([boundary.id, newer.id].sort())
    const fourth = await poll(third.cursor)
    expect(fourth.events).toEqual([])
  })

  it("reads more than one page and returns all new notifications oldest first", async () => {
    const { setup, poll } = await world()
    const first = await poll(undefined)
    const added = Array.from({ length: 150 }, (_, index) =>
      setup.fake.addNotification({
        type: "issueAssignedToYou",
        issueId: "issue-1",
        actorId: BOB.id,
        createdAt: iso(BASE + index * 1000),
      }),
    )
    const result = await poll(first.cursor)
    expect(result.events).toHaveLength(150)
    expect(result.events[0]).toMatchObject({
      key: `linear:notification:${added[0]?.id}`,
      occurredAt: BASE,
    })
    expect(result.events[149]).toMatchObject({
      key: `linear:notification:${added[149]?.id}`,
      occurredAt: BASE + 149_000,
    })
    expect(result.cursor).toEqual({
      createdAt: iso(BASE + 149_000),
      ids: [added[149]?.id],
    })
  })

  it("reports a gap when more than five pages are waiting", async () => {
    const { setup, poll } = await world()
    const first = await poll(undefined)
    const added = Array.from({ length: 520 }, (_, index) =>
      setup.fake.addNotification({
        type: "issueAssignedToYou",
        issueId: "issue-1",
        actorId: BOB.id,
        createdAt: iso(BASE + index * 1000),
      }),
    )
    const result = await poll(first.cursor)
    expect(result.events).toHaveLength(500)
    expect(result.gap).toBe("too many new notifications; older ones were skipped")
    expect(result.events[0]?.occurredAt).toBe(BASE + 20_000)
    expect(result.cursor).toEqual({
      createdAt: iso(BASE + 519_000),
      ids: [added[519]?.id],
    })
  })

  it("leaves the cursor unchanged when the notification query fails", async () => {
    const { setup, poll } = await world()
    const first = await poll(undefined)
    const added = setup.fake.addNotification({
      type: "issueAssignedToYou",
      issueId: "issue-1",
      actorId: BOB.id,
      createdAt: iso(BASE),
    })
    setup.fake.fail("Notifications", {
      status: 500,
      errors: [{ message: "Boom" }],
    })
    await expect(poll(first.cursor)).rejects.toThrow()
    setup.fake.clearFailures()
    const retry = await poll(first.cursor)
    expect(retry.events.map((event) => event.key)).toEqual([`linear:notification:${added.id}`])
    expect(retry.cursor).toEqual({ createdAt: iso(BASE), ids: [added.id] })
  })
})
