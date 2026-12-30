import type {
  ConnectionProvider,
  ConnectorDefinition,
  ConnectorJson,
  ConnectorSettingValues,
} from "@loutres/dsh-connectors/contract"
import { afterEach } from "vitest"
import { matrixConnector } from "../../../src/matrix/host/connector"
import type { DownloadFetch } from "../../../src/matrix/host/matrix/downloads"
import { matrixProvider } from "../../../src/matrix/host/provider"
import {
  botSubject,
  connectedView,
  connectionsSetup,
  type LedgerAction,
  OWNER,
  settle,
  type TestEnvironment,
} from "../../support/harness"
import { BOT, createFakeMatrix, type FakeMatrix } from "./fake-matrix"

const opened: FakeMatrix[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

export function memoryEnvironment(): TestEnvironment & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>()
  return {
    files,
    workspace: "/home/bot/workspace",
    async readFile(path, options) {
      const data = files.get(path)
      if (data === undefined) throw new Error(`no such file ${path}`)
      if (data.byteLength > options.maxBytes) {
        throw new Error(`${path} is larger than ${options.maxBytes} bytes`)
      }
      return data
    },
    async writeFile(path, data) {
      files.set(path, data)
    },
  }
}

export interface SentFetch {
  readonly url: string
  readonly method: string
  readonly headers: Readonly<Record<string, string>>
}

export async function matrixSetup(
  options: {
    readonly maxUploadBytes?: number
    readonly maxDownloadBytes?: number
    readonly redirectMedia?: boolean
    readonly defaultEncryption?: boolean
    readonly now?: number
  } = {},
) {
  const fake = createFakeMatrix({
    ...(options.redirectMedia === undefined ? {} : { redirectMedia: options.redirectMedia }),
    ...(options.defaultEncryption === undefined
      ? {}
      : { defaultEncryption: options.defaultEncryption }),
  })
  await fake.listen()
  opened.push(fake)
  const environment = memoryEnvironment()
  const fetches: SentFetch[] = []
  const fetchDownload: DownloadFetch = (url, init) => {
    fetches.push({ url, method: init.method, headers: init.headers })
    return fetch(url, init)
  }
  let currentNow = options.now ?? 1_700_000_000_000
  let txn = 0
  const provider = matrixProvider({
    fetchDownload,
    deadline: (ms) => AbortSignal.timeout(ms),
  })
  const connector = matrixConnector({
    maxUploadBytes: options.maxUploadBytes ?? 10 * 1024 * 1024,
    maxDownloadBytes: options.maxDownloadBytes ?? 20 * 1024 * 1024,
    now: () => currentNow,
    newId: () => `txn-${++txn}`,
  })
  const setup = connectionsSetup({
    providers: [provider as ConnectionProvider],
    connectors: [connector as ConnectorDefinition<unknown, unknown>],
    fetch: async () => {
      throw new Error("no OAuth here")
    },
    environment,
  })
  const accountLabel = `${BOT.id} (${new URL(fake.url).host})`
  const attempt = (token = BOT.token, request: Record<string, unknown> = {}) =>
    setup.panel.connectCredential(OWNER, {
      provider: "matrix",
      services: ["matrix"],
      server: fake.url,
      values: { "access-token": token },
      plainHttp: true,
      subject: botSubject("b1"),
      ...request,
    })
  const connect = async (token = BOT.token, request: Record<string, unknown> = {}) =>
    connectedView(await attempt(token, request))
  const ready = async (token = BOT.token, values: ConnectorSettingValues = {}) => {
    const view = await connect(token)
    await setup.settings.configure(
      botSubject("b1"),
      connector as ConnectorDefinition<unknown, unknown>,
      {
        enabled: true,
        values,
      },
    )
    await settle()
    return view
  }
  return {
    ...setup,
    fake,
    environment,
    fetches,
    provider,
    connector,
    attempt,
    connect,
    ready,
    accountLabel,
    setNow: (value: number) => {
      currentNow = value
    },
  }
}

export type MatrixSetup = Awaited<ReturnType<typeof matrixSetup>>

export const call = (tool: string, args: Record<string, unknown>, account = BOT.id) => ({
  botId: "b1",
  sessionId: "main-1",
  caller: "main" as const,
  connectorId: "matrix",
  tool,
  args: { account, ...args } as never,
})

export const signal = () => new AbortController().signal

export function run(setup: MatrixSetup, tool: string, args: Record<string, unknown>) {
  return setup.broker.call(call(tool, args, setup.accountLabel), signal())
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

export async function ask(setup: MatrixSetup, tool: string, args: Record<string, unknown>) {
  const before = setup.ledger.list("b1").length
  const pending = setup.broker.call(call(tool, args, setup.accountLabel), signal())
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

export async function approve(setup: MatrixSetup, actionId: string) {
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

export { OWNER }
