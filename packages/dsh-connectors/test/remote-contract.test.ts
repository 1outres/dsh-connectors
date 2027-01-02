import { describe, expect, it } from "vitest"
import { HUB_REMOTE } from "../src/client/remote"
import { HOST_REMOTE_CONTRIBUTION } from "../src/host/remote/registration"
import { watchStream } from "../src/host/remote/stream"
import {
  HubAccountsRemoteService,
  HubAsksRemoteService,
  HubEntriesRemoteService,
  HubInquiriesRemoteService,
  HubMcpRemoteService,
} from "../src/remote/services"
import { REMOTE_METHODS, REMOTE_PACKAGE } from "../src/shared/remote-contract"

const SERVICES = {
  connectorHubEntries: HubEntriesRemoteService,
  connectorHubAccounts: HubAccountsRemoteService,
  connectorHubAsks: HubAsksRemoteService,
  connectorHubMcp: HubMcpRemoteService,
  connectorHubInquiries: HubInquiriesRemoteService,
} as const

describe("the Remote contract", () => {
  it("has a service method for every endpoint and no method named remove", () => {
    for (const [namespace, service] of Object.entries(SERVICES)) {
      const methods = Object.getOwnPropertyNames(service.prototype).filter(
        (name) => name !== "constructor",
      )
      expect(methods.sort()).toEqual(
        Object.keys(REMOTE_METHODS[namespace as keyof typeof SERVICES]).sort(),
      )
      expect(methods).not.toContain("remove")
    }
  })

  it("registers every endpoint for the Host, streams cancellable by a signal", () => {
    const watchPage = HOST_REMOTE_CONTRIBUTION.invocations.find(
      (invocation) => invocation.id === `${REMOTE_PACKAGE}#connectorHubEntries/watchPage`,
    )
    expect(watchPage).toMatchObject({
      namespace: "connectorHubEntries",
      method: "watchPage",
      mode: "stream",
      cancellation: { parameter: "signal" },
      parameters: [
        { name: "subject", wire: "subject", source: "json" },
        { name: "cursor", wire: "cursor", source: "json", acceptsUndefined: true },
      ],
    })
    const edit = HOST_REMOTE_CONTRIBUTION.invocations.find(
      (invocation) => invocation.method === "editEntry",
    )
    expect(edit?.mode).toBeUndefined()
    expect(watchPage?.parameters[0]).not.toHaveProperty("acceptsUndefined")
    const overview = HOST_REMOTE_CONTRIBUTION.invocations.find(
      (invocation) => invocation.method === "watchOverview",
    )
    expect(overview?.parameters).toMatchObject([{ name: "cursor", acceptsUndefined: true }])
    const clientPage = HUB_REMOTE.descriptors.find(
      (descriptor) => descriptor.method === "watchPage",
    )
    expect(clientPage?.parameters).toMatchObject([
      { name: "subject" },
      { name: "cursor", acceptsUndefined: true },
    ])
    expect(HOST_REMOTE_CONTRIBUTION.invocations).toHaveLength(29)
  })
})

describe("a watched stream", () => {
  it("yields the first value, then one per change, until the signal aborts", async () => {
    let value = 1
    let notify = () => {}
    let unsubscribed = false
    const abort = new AbortController()
    const stream = watchStream(
      () => value,
      (listener) => {
        notify = listener
        return () => {
          unsubscribed = true
        }
      },
      abort.signal,
    )[Symbol.asyncIterator]()
    expect(await stream.next()).toEqual({ value: 1, done: false })
    const second = stream.next()
    value = 2
    notify()
    expect(await second).toEqual({ value: 2, done: false })
    const third = stream.next()
    abort.abort()
    expect(await third).toEqual({ value: undefined, done: true })
    expect(unsubscribed).toBe(true)
  })
})
