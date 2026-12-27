import type { ConnectionProvider, ConnectorDefinition } from "@loutres/dsh-connectors/contract"
import { afterEach } from "vitest"
import { cloudflareConnector } from "../../../src/cloudflare/host/connector"
import { cloudflareProvider } from "../../../src/cloudflare/host/provider"
import {
  ACCOUNT_NAME,
  createFakeCloudflare,
  type FakeCloudflare,
  TOKEN,
} from "../../fakes/fake-cloudflare"
import {
  botSubject,
  connectedView,
  connectionsSetup,
  type LedgerAction,
  memoryEnvironment,
  OWNER,
  settle,
  type TestEnvironment,
} from "../../support/harness"

const opened: FakeCloudflare[] = []

afterEach(async () => {
  for (const fake of opened.splice(0)) await fake.close()
})

export interface CloudflareSetupOptions {
  readonly maxUploadBytes?: number
  readonly maxDownloadBytes?: number
  readonly token?: string
}

export async function cloudflareSetup(options: CloudflareSetupOptions = {}) {
  const fake = await createFakeCloudflare(
    options.token === undefined ? {} : { token: options.token },
  )
  await fake.listen()
  opened.push(fake)
  const environment: TestEnvironment = memoryEnvironment()
  const provider = cloudflareProvider({ baseUrl: fake.url })
  const connector = cloudflareConnector({
    maxUploadBytes: options.maxUploadBytes ?? 20 * 1024 * 1024,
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
  const token = options.token ?? TOKEN
  const attempt = (value = token) =>
    setup.panel.connectCredential(OWNER, {
      provider: "cloudflare",
      services: ["cloudflare"],
      server: fake.url,
      values: { "api-token": value },
      plainHttp: true,
      subject: botSubject("b1"),
    })
  const connect = async (value = token) => connectedView(await attempt(value))
  const ready = async (value = token) => {
    const view = await connect(value)
    await setup.settings.configure(
      botSubject("b1"),
      connector as ConnectorDefinition<unknown, unknown>,
      { enabled: true, values: {} },
    )
    await settle()
    return view
  }
  return { ...setup, fake, environment, provider, connector, attempt, connect, ready }
}

export type CloudflareSetup = Awaited<ReturnType<typeof cloudflareSetup>>

export const call = (tool: string, args: Record<string, unknown>, account = ACCOUNT_NAME) => ({
  botId: "b1",
  sessionId: "main-1",
  caller: "main" as const,
  connectorId: "cloudflare",
  tool,
  args: { account, ...args } as never,
})

export const signal = () => new AbortController().signal

export function run(setup: CloudflareSetup, tool: string, args: Record<string, unknown>) {
  return setup.broker.call(call(tool, args), signal())
}

export async function ask(setup: CloudflareSetup, tool: string, args: Record<string, unknown>) {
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

export async function approve(setup: CloudflareSetup, actionId: string) {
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

export const resultOf = (reply: { readonly data: unknown }) =>
  (reply.data as { readonly result: Record<string, unknown> }).result

export { ACCOUNT_NAME, OWNER, TOKEN }
