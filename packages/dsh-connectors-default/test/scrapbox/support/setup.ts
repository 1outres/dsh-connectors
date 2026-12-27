import type {
  ConnectionProvider,
  ConnectorDefinition,
  ConnectorJson,
} from "@loutres/dsh-connectors/contract"
import { afterEach } from "vitest"
import type { ScrapboxAccess } from "../../../src/scrapbox/host/access"
import { scrapboxConnector } from "../../../src/scrapbox/host/connector"
import { scrapboxProvider } from "../../../src/scrapbox/host/provider"
import {
  botSubject,
  connectedView,
  connectionsSetup,
  type LedgerAction,
  OWNER,
  settle,
} from "../../support/harness"
import { ANN_PAT, createFakeCosense, type FakeCosense } from "./fake-cosense"

const opened: FakeCosense[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

export async function providerSetup(options: { readonly base?: string } = {}) {
  const fake = createFakeCosense(options)
  await fake.listen()
  opened.push(fake)
  const provider = scrapboxProvider()
  const setup = connectionsSetup({
    providers: [provider as ConnectionProvider],
    connectors: [],
  })
  const attempt = (token = ANN_PAT, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "scrapbox",
      services: ["scrapbox"],
      server: fake.url,
      values: { pat: token },
      plainHttp: true,
      subject: botSubject("b1"),
      ...request,
    })
  const connect = async (token = ANN_PAT, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(token, request))
  return { ...setup, fake, provider, attempt, connect }
}

export type ProviderSetup = Awaited<ReturnType<typeof providerSetup>>

export async function scrapboxSetup(
  options: { readonly base?: string; readonly projects?: string } = {},
) {
  const fake = createFakeCosense(options)
  await fake.listen()
  opened.push(fake)
  const provider = scrapboxProvider()
  let lineSerial = 0
  const newLineId = () => {
    lineSerial += 1
    return lineSerial.toString(16).padStart(24, "0")
  }
  const connector = scrapboxConnector({ newLineId })
  const setup = connectionsSetup({
    providers: [provider as ConnectionProvider],
    connectors: [connector as ConnectorDefinition<unknown, unknown>],
  })
  const attempt = (token = ANN_PAT, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "scrapbox",
      services: ["scrapbox"],
      server: fake.url,
      values: { pat: token },
      plainHttp: true,
      subject: botSubject("b1"),
      ...request,
    })
  const connect = async (token = ANN_PAT, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(token, request))
  const ready = async (token = ANN_PAT, projects = options.projects ?? "help-jp") => {
    const view = await connect(token)
    await setup.settings.configure(
      botSubject("b1"),
      connector as ConnectorDefinition<unknown, unknown>,
      { enabled: true, values: { projects } },
    )
    await settle()
    return view
  }
  return { ...setup, fake, provider, connector, newLineId, attempt, connect, ready }
}

export type ScrapboxSetup = Awaited<ReturnType<typeof scrapboxSetup>>

export async function openAccess(setup: Pick<ProviderSetup, "connectionStore" | "open">) {
  const record = setup.connectionStore.list()[0]
  if (record === undefined) throw new Error("no connection")
  const openedConnection = await setup.open(record, new AbortController().signal)
  return {
    access: openedConnection.connection.access as ScrapboxAccess,
    release: openedConnection.release,
  }
}

export const signal = () => new AbortController().signal

export const call = (tool: string, args: Record<string, unknown>, account = "ann@example.com") => ({
  botId: "b1",
  sessionId: "main-1",
  caller: "main" as const,
  connectorId: "scrapbox",
  tool,
  args: { account, ...args } as never,
})

export function run(setup: ScrapboxSetup, tool: string, args: Record<string, unknown>) {
  return setup.broker.call(call(tool, args), signal())
}

export interface ToolOutput {
  readonly text: string
  readonly data: ConnectorJson
}

export function outputOf(reply: {
  readonly text: string
  readonly data: { readonly result?: unknown }
}): ToolOutput {
  const marker = "\n\nResult:"
  const end = reply.text.indexOf(marker)
  return {
    text: end === -1 ? reply.text : reply.text.slice(0, end),
    data: (reply.data.result ?? null) as ConnectorJson,
  }
}

export function actionResult(action: LedgerAction): ToolOutput {
  if (action.status.state !== "succeeded") {
    return {
      text: action.status.state === "failed" ? (action.status.reason ?? "") : "",
      data: null,
    }
  }
  return { text: action.status.text ?? "", data: action.status.result ?? null }
}

export async function ask(setup: ScrapboxSetup, tool: string, args: Record<string, unknown>) {
  const before = setup.ledger.list("b1").length
  const pending = setup.broker.call(call(tool, args), signal())
  let failure: unknown
  pending.catch((error: unknown) => {
    failure = error
  })
  for (
    let index = 0;
    index < 200 && setup.ledger.list("b1").length === before && failure === undefined;
    index += 1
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

export async function approve(setup: ScrapboxSetup, actionId: string) {
  await setup.broker.recordDecision({
    botId: "b1",
    actionId,
    decision: "approve",
    origin: { kind: "web" },
  })
  for (let index = 0; index < 50; index += 1) {
    await settle()
    const state = setup.ledger.get(actionId)?.status.state
    if (state !== "approved" && state !== "executing") break
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  const action = setup.ledger.get(actionId)
  if (action === undefined) throw new Error(`no action ${actionId}`)
  return action
}

export const fieldsOf = (action: {
  readonly preview: {
    readonly fields: readonly { readonly label: string; readonly value: string }[]
  }
}) => Object.fromEntries(action.preview.fields.map((field) => [field.label, field.value]))

export const failureOf = (action: LedgerAction) =>
  action.status.state === "failed" ? action.status.reason : undefined
