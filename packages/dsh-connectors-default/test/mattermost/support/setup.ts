import type {
  ConnectionProvider,
  ConnectorDefinition,
  ConnectorJson,
} from "@loutres/dsh-connectors/contract"
import { afterEach } from "vitest"
import { mattermostConnector } from "../../../src/mattermost/host/connector"
import { mattermostProvider } from "../../../src/mattermost/host/provider"
import {
  BOT,
  BOT_TOKEN,
  createFakeMattermost,
  type FakeMattermost,
} from "../../fakes/fake-mattermost/index.js"
import {
  botSubject,
  connectedView,
  connectionsSetup,
  type LedgerAction,
  memoryEnvironment,
  OWNER,
  settle,
} from "../../support/harness"

const opened: FakeMattermost[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

export async function mattermostSetup(
  options: {
    readonly version?: string
    readonly basePath?: string
    readonly emptyChannels?: "partial" | "not-found" | "empty"
    readonly nullLists?: boolean
    readonly maxUploadBytes?: number
    readonly maxDownloadBytes?: number
  } = {},
) {
  const fake = createFakeMattermost({
    ...(options.version === undefined ? {} : { version: options.version }),
    ...(options.basePath === undefined ? {} : { basePath: options.basePath }),
    ...(options.emptyChannels === undefined ? {} : { emptyChannels: options.emptyChannels }),
    ...(options.nullLists === undefined ? {} : { nullLists: options.nullLists }),
  })
  await fake.listen()
  opened.push(fake)
  const environment = memoryEnvironment()
  const provider = mattermostProvider()
  const connector = mattermostConnector({
    maxUploadBytes: options.maxUploadBytes ?? 10 * 1024 * 1024,
    maxDownloadBytes: options.maxDownloadBytes ?? 20 * 1024 * 1024,
  })
  const setup = connectionsSetup({
    providers: [provider as ConnectionProvider],
    connectors: [connector as ConnectorDefinition<unknown, unknown>],
    fetch: async () => {
      throw new Error("no OAuth here")
    },
    environment,
  })
  const attempt = (token = BOT_TOKEN, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "mattermost",
      services: ["mattermost"],
      server: fake.url,
      values: { token },
      plainHttp: true,
      subject: botSubject("b1"),
      ...request,
    })
  const connect = async (token = BOT_TOKEN, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(token, request))
  const ready = async (token = BOT_TOKEN) => {
    const view = await connect(token)
    await setup.settings.configure(
      botSubject("b1"),
      connector as ConnectorDefinition<unknown, unknown>,
      {
        enabled: true,
        values: {},
      },
    )
    await settle()
    return view
  }
  return { ...setup, fake, environment, provider, connector, attempt, connect, ready }
}

export type MattermostSetup = Awaited<ReturnType<typeof mattermostSetup>>

export const call = (tool: string, args: Record<string, unknown>, account = BOT.username) => ({
  botId: "b1",
  sessionId: "main-1",
  caller: "main" as const,
  connectorId: "mattermost",
  tool,
  args: { account, ...args } as never,
})

export const signal = () => new AbortController().signal

export function run(
  setup: MattermostSetup,
  tool: string,
  args: Record<string, unknown>,
  account = BOT.username,
) {
  return setup.broker.call(call(tool, args, account), signal())
}

export interface ToolResult {
  readonly text: string
  readonly data: ConnectorJson
}

export function outputOf(reply: { readonly text?: string; readonly data: unknown }): ToolResult {
  const text = reply.text ?? ""
  const marker = "\n\nResult:"
  const end = text.indexOf(marker)
  return {
    text: end === -1 ? text : text.slice(0, end),
    data: (reply.data as { readonly result: ConnectorJson }).result,
  }
}

export function actionResult(action: LedgerAction): ToolResult {
  if (action.status.state !== "succeeded") {
    return {
      text: action.status.state === "failed" ? (action.status.reason ?? "") : "",
      data: null,
    }
  }
  return { text: action.status.text ?? "", data: action.status.result ?? null }
}

export async function ask(setup: MattermostSetup, tool: string, args: Record<string, unknown>) {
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

export async function approve(setup: MattermostSetup, actionId: string) {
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

export { BOT, BOT_TOKEN, OWNER }
