import { describe, expect, it } from "vitest"
import type { ClientContext } from "../src/client/dsh"
import { HUB_REMOTE } from "../src/client/remote"
import { NAMESPACE, SEAT_SLOTS, SETTINGS_SECTION, wireSlots } from "../src/client/wiring"
import { REMOTE_ENDPOINTS } from "../src/shared/remote-contract"
import { fakeFace } from "./support/client"

function fakeContext() {
  const registered: Record<string, unknown>[] = []
  const injected: string[] = []
  const effects: string[] = []
  const ctx = {
    effect(effect: () => unknown, label?: string) {
      effects.push(label ?? "")
      effect()
    },
    get: () => undefined,
    slots: {
      inject(key: string, register: () => () => void) {
        injected.push(key)
        return register()
      },
      register(options: Record<string, unknown>) {
        registered.push(options)
        return () => {}
      },
    },
    locale: {
      register: () => () => {},
      bind: () => (key: string) => key,
      resolveText: (text: unknown) => String(text),
      getSnapshot: () => ({ active: "en" }),
    },
    remote: { $mount: async () => async () => {} },
    connection: { generation: { getSnapshot: () => undefined, subscribe: () => () => {} } },
  } as unknown as ClientContext
  return { ctx, registered, injected, effects }
}

describe("the client wiring", () => {
  it("adds the settings page, its icon, the slot seats, the catalog picker, the MCP screens, the inquiries and the approval detail", () => {
    const { ctx, registered, injected } = fakeContext()
    wireSlots(ctx, fakeFace().face)
    expect(injected).toEqual([
      "shell.overlay",
      "settings.section",
      "settings.section.icon",
      "connectorHub.source.input",
      "connectorHub.source.input",
      "connectorHub.entry.section",
      "connectorHub.page.notices",
      "conversation.approval.detail",
    ])
    expect(
      registered
        .filter((options) => typeof options.key === "string")
        .map((options) => [options.name, options.key]),
    ).toEqual([
      ["connectorHub.source.input", "catalog"],
      ["connectorHub.source.input", "mcp"],
      ["connectorHub.entry.section", "mcp"],
      ["connectorHub.page.notices", "inquiries"],
    ])
    expect(registered.find((options) => options.name === "settings.section")).toMatchObject({
      id: SETTINGS_SECTION.id,
      locale: NAMESPACE,
    })
    expect(registered.find((options) => options.name === "shell.overlay")).toMatchObject({
      children: SEAT_SLOTS,
    })
    expect(
      registered.find((options) => options.name === "connectorHub.source.input"),
    ).toMatchObject({ key: "catalog" })
    expect(Object.keys(SEAT_SLOTS)).toEqual([
      "connectorHub.source.input",
      "connectorHub.entry.section",
      "connectorHub.entry.targetSection",
      "connectorHub.account.signIn",
      "connectorHub.page.notices",
    ])
  })

  it("mounts the same Remote endpoints the Host registers", () => {
    expect(HUB_REMOTE.descriptors.map((descriptor) => descriptor.id)).toEqual(
      REMOTE_ENDPOINTS.map((endpoint) => endpoint.id),
    )
  })
})
