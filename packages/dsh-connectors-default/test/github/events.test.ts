import type { ConnectorConnection, ConnectorJson } from "@loutres/dsh-connectors/contract"
import { describe, expect, it } from "vitest"
import type { GitHubAccess } from "../../src/github/host/access"
import { BOT_FINE, BOT_NO_NOTIFY } from "../fakes/fake-github/index"
import { FULL, standardRepo } from "./support/fixtures"
import { githubSetup } from "./support/setup"

async function fixtureSetup() {
  const setup = await githubSetup()
  standardRepo(setup.fake)
  await setup.ready()
  const events = setup.connector.events
  if (events === undefined) throw new Error("the GitHub connector has no event source")
  return { setup, events }
}

async function open(setup: Awaited<ReturnType<typeof githubSetup>>) {
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const opened = await setup.open(record, new AbortController().signal)
  const source = {
    connection: opened.connection as ConnectorConnection<GitHubAccess>,
    signal: new AbortController().signal,
    settings: {},
  }
  return { source, release: opened.release }
}

function cursorOf(value: ConnectorJson) {
  return value as {
    readonly lastModified: string
    readonly etag: string
    readonly pollAfter: number
    readonly skip?: readonly string[]
  }
}

describe("GitHub notification events", () => {
  it("takes a baseline on the first poll and then delivers new notifications", async () => {
    const { setup, events } = await fixtureSetup()
    const { source, release } = await open(setup)
    try {
      const first = await events.poll(source, undefined)
      expect(first.events).toEqual([])
      const cursor = cursorOf(first.cursor)
      expect(cursor.lastModified).toBeTypeOf("string")
      expect(cursor.etag).toBeTypeOf("string")
      expect(cursor.pollAfter).toBe(setup.clock.now() + 60_000)
      await setup.clock.advance(61_000)
      const added = setup.fake.addNotification({
        repository: FULL,
        reason: "review_requested",
        subjectTitle: "Add the login fix",
        subjectType: "PullRequest",
        subjectUrl: `${setup.fake.url}/repos/${FULL}/pulls/3`,
      })
      const second = await events.poll(source, first.cursor)
      expect(second.events).toHaveLength(1)
      expect(second.events[0]).toMatchObject({
        kind: "github.notification.review_requested",
        summary: expect.stringContaining("pull request #3"),
        ref: {
          thread_id: added.id,
          reason: "review_requested",
          repository: FULL,
          subject_type: "PullRequest",
          subject_number: "3",
        },
      })
      expect(second.events[0]?.own).toBeUndefined()
    } finally {
      await release()
    }
  })

  it("does not deliver the notifications it skipped on the first poll", async () => {
    const { setup, events } = await fixtureSetup()
    const firstNotification = setup.fake.addNotification({
      repository: FULL,
      reason: "mention",
      subjectTitle: "Old notification",
      subjectType: "Issue",
      subjectUrl: `${setup.fake.url}/repos/${FULL}/issues/1`,
    })
    const { source, release } = await open(setup)
    try {
      const first = await events.poll(source, undefined)
      expect(first.events).toEqual([])
      expect(cursorOf(first.cursor).skip).toContain(
        `${firstNotification.id}:${firstNotification.updatedAt}`,
      )
      await setup.clock.advance(61_000)
      const secondNotification = setup.fake.addNotification({
        repository: FULL,
        reason: "comment",
        subjectTitle: "New notification",
        subjectType: "Issue",
        subjectUrl: `${setup.fake.url}/repos/${FULL}/issues/1`,
      })
      const second = await events.poll(source, first.cursor)
      expect(second.events).toHaveLength(1)
      expect(second.events[0]?.ref).toMatchObject({ thread_id: secondNotification.id })
      expect(second.events[0]?.kind).toBe("github.notification.comment")
    } finally {
      await release()
    }
  })

  it("uses ETag and honors the poll interval", async () => {
    const { setup, events } = await fixtureSetup()
    setup.fake.pollInterval = 120
    setup.fake.ignoreIfModifiedSince = true
    const { source, release } = await open(setup)
    try {
      const first = await events.poll(source, undefined)
      const cursor = cursorOf(first.cursor)
      expect(cursor.pollAfter).toBe(setup.clock.now() + 120_000)
      const callsAfterFirst = setup.fake.calls.length
      await setup.clock.advance(60_000)
      const early = await events.poll(source, first.cursor)
      expect(early.events).toEqual([])
      expect(setup.fake.calls.length).toBe(callsAfterFirst)
      await setup.clock.advance(61_000)
      const second = await events.poll(source, first.cursor)
      expect(second.events).toEqual([])
      expect(setup.fake.calls.length).toBe(callsAfterFirst + 1)
      const conditional = setup.fake.calls.at(-1)
      expect(conditional?.headers["if-none-match"]).toBe(cursor.etag)
      expect(conditional?.headers["if-modified-since"]).toBe(cursor.lastModified)
    } finally {
      await release()
    }
  })

  it("marks an event from its own write with own", async () => {
    const { setup, events } = await fixtureSetup()
    const { source, release } = await open(setup)
    try {
      const first = await events.poll(source, undefined)
      await setup.clock.advance(61_000)
      const reply = await setup.run("create_comment", {
        repository: FULL,
        number: 1,
        body: "Written by the connector.",
      })
      const actionId = reply.actionId
      if (actionId === undefined) throw new Error("the comment was not queued")
      await setup.approve(actionId)
      const repo = setup.fake.repo("octo", "demo")
      const comment = [...repo.comments.values()].find(
        (item) => item.body === "Written by the connector.",
      )
      if (comment === undefined) throw new Error("the comment was not written")
      setup.fake.addNotification({
        repository: FULL,
        reason: "comment",
        subjectTitle: "Fix the login page",
        subjectType: "Issue",
        subjectUrl: `${setup.fake.url}/repos/${FULL}/issues/1`,
        updatedAt: comment.updatedAt,
      })
      const second = await events.poll(source, first.cursor)
      expect(second.events).toHaveLength(1)
      expect(second.events[0]?.own).toBe(true)
    } finally {
      await release()
    }
  })

  it("uses the other kind for an unknown reason", async () => {
    const { setup, events } = await fixtureSetup()
    const { source, release } = await open(setup)
    try {
      const first = await events.poll(source, undefined)
      await setup.clock.advance(61_000)
      setup.fake.addNotification({
        repository: FULL,
        reason: "something_new",
        subjectTitle: "A new reason",
        subjectType: "Issue",
        subjectUrl: `${setup.fake.url}/repos/${FULL}/issues/1`,
      })
      const second = await events.poll(source, first.cursor)
      expect(second.events[0]?.kind).toBe("github.notification.other")
    } finally {
      await release()
    }
  })

  it("fails with a clear message when the token cannot use notifications", async () => {
    for (const token of [BOT_FINE, BOT_NO_NOTIFY]) {
      const setup = await githubSetup()
      standardRepo(setup.fake)
      await setup.ready(token)
      const events = setup.connector.events
      if (events === undefined) throw new Error("no events")
      const { source, release } = await open(setup)
      try {
        await expect(events.poll(source, undefined)).rejects.toThrow(
          token === BOT_FINE
            ? "GitHub notifications need a classic personal access token with the notifications (or repo) scope."
            : "This classic personal access token cannot use GitHub notifications.",
        )
      } finally {
        await release()
      }
    }
  })
})
