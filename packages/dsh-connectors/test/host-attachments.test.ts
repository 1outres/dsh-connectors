import { describe, expect, it } from "vitest"
import type {
  ConnectorAttachment,
  ConnectorAttachmentSource,
  ConnectorContext,
} from "../src/contract"
import { type AttachmentKey, createConnectorAttachments } from "../src/host/attachments"

const context = (signal: AbortSignal): ConnectorContext => ({
  target: { kind: "bot", id: "b1", title: "Bot" },
  entry: { id: "e1", source: "catalog", connector: "wiki", scope: { kind: "global" } },
  settings: {},
  signal,
  capability: () => {
    throw new Error("unused")
  },
})

const key = (entryId = "e1", targetId = "b1"): AttachmentKey => ({
  target: { kind: "bot", id: targetId },
  entryId,
  connectorId: "wiki",
})

describe("connector attachments", () => {
  it("opens one resource per target and entry and shares it", async () => {
    let opens = 0
    let disposed = 0
    const signals: AbortSignal[] = []
    const source: ConnectorAttachmentSource<unknown> = {
      async open(ctx) {
        opens += 1
        signals.push(ctx.signal)
        return {
          value: { opens },
          async dispose() {
            disposed += 1
          },
        }
      },
    }
    const attachments = createConnectorAttachments({ warn: () => {} })
    const [first, second] = await Promise.all([
      attachments.get(key(), source, context),
      attachments.get(key(), source, context),
    ])
    expect(first).toEqual(second)
    expect(first).toEqual({ opens: 1 })
    expect(opens).toBe(1)
    const other = await attachments.get(key("e2"), source, context)
    expect(other).toEqual({ opens: 2 })
    await attachments.release(key())
    expect(disposed).toBe(1)
    expect(signals[0]?.aborted).toBe(true)
    await attachments.dispose()
    expect(disposed).toBe(2)
  })

  it("forgets a resource whose ended promise resolves, and releases by entry or target", async () => {
    let opens = 0
    let end: (() => void) | undefined
    const source: ConnectorAttachmentSource<unknown> = {
      async open() {
        opens += 1
        const ended = new Promise<void>((resolve) => {
          end = resolve
        })
        return { value: opens, ended, dispose: async () => {} }
      },
    }
    const attachments = createConnectorAttachments({ warn: () => {} })
    expect(await attachments.get(key(), source, context)).toBe(1)
    end?.()
    await Promise.resolve()
    await Promise.resolve()
    expect(await attachments.get(key(), source, context)).toBe(2)
    await attachments.get(key("e2"), source, context)
    await attachments.releaseEntry("e2")
    await attachments.releaseTarget({ kind: "bot", id: "b1" })
    expect(await attachments.get(key(), source, context)).toBe(4)
    await attachments.dispose()
  })

  it("releases one entry of one target and keeps the other targets and entries", async () => {
    const disposed: string[] = []
    const sourceOf = (name: string): ConnectorAttachmentSource<unknown> => ({
      open: async () => ({
        value: name,
        dispose: async () => {
          disposed.push(name)
        },
      }),
    })
    const attachments = createConnectorAttachments({ warn: () => {} })
    await attachments.get(key("e1", "b1"), sourceOf("b1/e1"), context)
    await attachments.get(key("e2", "b1"), sourceOf("b1/e2"), context)
    await attachments.get(key("e1", "b2"), sourceOf("b2/e1"), context)
    await attachments.get(key("e2", "b2"), sourceOf("b2/e2"), context)
    await attachments.releaseTargetEntry({ kind: "bot", id: "b1" }, "e1")
    expect(disposed).toEqual(["b1/e1"])
    await attachments.releaseEntry("e2")
    expect(disposed).toEqual(["b1/e1", "b1/e2", "b2/e2"])
    await attachments.dispose()
    expect(disposed).toEqual(["b1/e1", "b1/e2", "b2/e2", "b2/e1"])
  })

  it("warns when a resource cannot be disposed and forgets a failed open", async () => {
    const warnings: string[] = []
    let fail = true
    let opens = 0
    const source: ConnectorAttachmentSource<unknown> = {
      async open(): Promise<ConnectorAttachment<unknown>> {
        opens += 1
        if (fail) throw new Error("cannot start")
        return {
          value: opens,
          async dispose() {
            throw new Error("cannot stop")
          },
        }
      },
    }
    const attachments = createConnectorAttachments({
      warn: (message) => {
        warnings.push(message)
      },
    })
    await expect(attachments.get(key(), source, context)).rejects.toThrow("cannot start")
    fail = false
    expect(await attachments.get(key(), source, context)).toBe(2)
    await attachments.release(key())
    expect(warnings).toEqual([
      'connector-hub: could not dispose the resource of connector "wiki": cannot stop',
    ])
    await attachments.dispose()
  })
})
