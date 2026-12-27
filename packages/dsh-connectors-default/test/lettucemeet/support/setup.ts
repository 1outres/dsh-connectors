import type { ConnectionProvider, ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import { afterEach } from "vitest"
import { lettucemeetConnector } from "../../../src/lettucemeet/host/connector"
import { lettucemeetProvider } from "../../../src/lettucemeet/host/provider"
import {
  botSubject,
  connectedView,
  connectionsSetup,
  type LedgerAction,
  OWNER,
  settle,
} from "../../support/harness"
import { createFakeLettuceMeet, type FakeLettuceMeet, OWNER_TOKEN } from "./fake-lettucemeet"

const opened: FakeLettuceMeet[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

export async function lettucemeetSetup(options: { readonly token?: string } = {}) {
  const fake = createFakeLettuceMeet(options)
  await fake.listen()
  opened.push(fake)
  const provider = lettucemeetProvider()
  const connector = lettucemeetConnector()
  const setup = connectionsSetup({
    providers: [provider as ConnectionProvider],
    connectors: [connector as ConnectorDefinition<unknown, unknown>],
    fetch: async () => {
      throw new Error("no OAuth here")
    },
  })
  const attempt = (token = OWNER_TOKEN, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "lettucemeet",
      services: ["lettucemeet"],
      server: fake.url,
      values: { "session-token": token },
      ...request,
    })
  const connect = async (token = OWNER_TOKEN, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(token, request))
  const ready = async (token = OWNER_TOKEN, values: Record<string, unknown> = {}) => {
    const view = await connect(token)
    await setup.settings.configure(
      botSubject("b1"),
      connector as ConnectorDefinition<unknown, unknown>,
      { enabled: true, values },
    )
    await settle()
    return view
  }
  return { ...setup, fake, provider, connector, attempt, connect, ready }
}

export type LettuceMeetSetup = Awaited<ReturnType<typeof lettucemeetSetup>>

export const call = (
  tool: string,
  args: Record<string, unknown>,
  account = "alice@example.com",
) => ({
  botId: "b1",
  sessionId: "main-1",
  caller: "main" as const,
  connectorId: "lettucemeet",
  tool,
  args: { account, ...args } as never,
})

export const signal = () => new AbortController().signal

export async function run(setup: LettuceMeetSetup, tool: string, args: Record<string, unknown>) {
  return setup.broker.call(call(tool, args), signal())
}

export async function approve(
  setup: LettuceMeetSetup,
  tool: string,
  args: Record<string, unknown>,
) {
  const reply = await run(setup, tool, args)
  if (reply.actionId === undefined) throw new Error(`no approval was asked for ${tool}`)
  return decide(setup, reply.actionId)
}

export async function decide(setup: LettuceMeetSetup, actionId: string) {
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

export function toolData(reply: { readonly data: { readonly result?: unknown } }): unknown {
  return reply.data.result
}

export const fieldsOf = (action: Pick<LedgerAction, "preview">) =>
  Object.fromEntries(action.preview.fields.map((field) => [field.label, field.value]))

export const failureOf = (action: LedgerAction) =>
  action.status.state === "failed" ? action.status.reason : undefined

export function actionOf(setup: LettuceMeetSetup, actionId: string | undefined): LedgerAction {
  if (actionId === undefined) throw new Error("the call made no action")
  const action = setup.ledger.get(actionId)
  if (action === undefined) throw new Error(`no action ${actionId}`)
  return action
}
