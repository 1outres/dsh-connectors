import type { ConnectionProvider, ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import { afterEach } from "vitest"
import { linearConnector } from "../../../src/linear/host/connector"
import { linearProvider } from "../../../src/linear/host/provider"
import {
  botSubject,
  connectedView,
  connectionsSetup,
  type LedgerAction,
  OWNER,
  settle,
} from "../../support/harness"
import { ANN_KEY, createFakeLinear, type FakeLinear } from "./fake-linear"

const opened: FakeLinear[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

export async function linearSetup() {
  const fake = createFakeLinear()
  await fake.listen()
  opened.push(fake)
  const provider = linearProvider()
  const connector = linearConnector()
  const setup = connectionsSetup({
    providers: [provider as ConnectionProvider],
    connectors: [connector as ConnectorDefinition<unknown, unknown>],
    environment: undefined,
  })
  const attempt = (key = ANN_KEY, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "linear",
      services: ["linear"],
      server: fake.url,
      values: { "api-key": key },
      subject: botSubject("b1"),
      ...request,
    })
  const connect = async (key = ANN_KEY, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(key, request))
  const ready = async (key = ANN_KEY) => {
    const view = await connect(key)
    await setup.settings.configure(
      botSubject("b1"),
      connector as ConnectorDefinition<unknown, unknown>,
      { enabled: true, values: {} },
    )
    await settle()
    return view
  }
  return { ...setup, fake, provider, connector, attempt, connect, ready }
}

export type LinearSetup = Awaited<ReturnType<typeof linearSetup>>

export const call = (tool: string, args: Record<string, unknown>, account = "ann@example.com") => ({
  botId: "b1",
  sessionId: "main-1",
  caller: "main" as const,
  connectorId: "linear",
  tool,
  args: { account, ...args } as never,
})

export const signal = () => new AbortController().signal

export function run(setup: LinearSetup, tool: string, args: Record<string, unknown>) {
  return setup.broker.call(call(tool, args), signal())
}

export async function ask(setup: LinearSetup, tool: string, args: Record<string, unknown>) {
  const before = setup.ledger.list("b1").length
  const pending = setup.broker.call(call(tool, args), signal())
  let failure: unknown
  pending.catch((error: unknown) => {
    failure = error
  })
  for (
    let i = 0;
    i < 200 && setup.ledger.list("b1").length === before && failure === undefined;
    i += 1
  ) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  await setup.clock.advance(11 * 60_000)
  await pending
  const action = setup.ledger.list("b1").at(-1)
  if (action === undefined || setup.ledger.list("b1").length === before) {
    throw new Error("the call made no action")
  }
  return action
}

export const fieldsOf = (action: {
  readonly preview: {
    readonly fields: readonly { readonly label: string; readonly value: string }[]
  }
}) => Object.fromEntries(action.preview.fields.map((field) => [field.label, field.value]))

export async function approve(setup: LinearSetup, actionId: string) {
  await setup.broker.recordDecision({
    botId: "b1",
    actionId,
    decision: "approve",
    origin: { kind: "web" },
  })
  for (let i = 0; i < 50; i += 1) {
    await settle()
    const state = setup.ledger.get(actionId)?.status.state
    if (state !== "approved" && state !== "executing") break
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  const action = setup.ledger.get(actionId)
  if (action === undefined) throw new Error(`no action ${actionId}`)
  return action
}

export const failureOf = (action: LedgerAction) =>
  action.status.state === "failed" ? action.status.reason : undefined

export function dataOf(reply: { readonly data: unknown }) {
  return (reply.data as { readonly result?: Record<string, unknown> }).result ?? {}
}
